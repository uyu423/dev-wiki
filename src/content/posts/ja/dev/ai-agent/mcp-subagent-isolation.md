---
title: "MCP サブエージェント隔離パターン（Context7 の発想を Atlassian/GitHub に拡張）"
description: "MCP の読み取り系ツール出力をサブエージェント隔離で最小化するパターン（33〜94% 節約）と最小サンプル"
createdAt: 2026-03-16T16:20:00.800Z
updatedAt: 2026-03-16T16:45:21.683Z
tags: ["subagent","context-window","context7","atlassian","progressive-disclosure","read-write-separation","github","mcp"]
---

> [!NOTE]
> MCP ツールの応答がメインのコンテキストを「溢れさせる」問題を、**サブエージェント隔離 + 要約/全文モード + 読み取り/書き込み分離**で解決するパターンをまとめます。

## 背景: なぜこのパターンが必要か

メインエージェントが MCP ツールを直接呼ぶと、**ツール応答の全文がメインのコンテキストに注入**されます。主な問題は 2 つです。

1) **コンテキストの浪費（ノイズ）**
- API 応答には不要なフィールド（メタデータ、URL リスト、テスト fixture など）が多く、ノイズが蓄積します。

2) **情報品質の低下（単発応答の限界）**
- 実際の質問は複合的（例:「PR #123 のリスクは？」）ですが、生の MCP ツールは多くの場合 **単一エンドポイントの応答**しか返しません。
- diff/ファイル一覧/レビュー/状態などを追加で呼び、コンテキスト消費が増えます。

## 中核アイデア: サブエージェント隔離 + 応答の蒸留

メインのコンテキストを「保管庫」にせず、**読み取り系は隔離コンテキストのサブエージェントに委譲**し、メインには蒸留結果だけを返します。

```text
[Main]  "PR #123 を確認して"
  -> spawn
[Subagent (isolated context)]
  -> PR メタ取得
  -> diff 取得
  -> ファイル一覧取得
  -> レビュー/コメント/状態取得
  -> ノイズ除去 + パターン分析 + 構造化
  <- 要約（または全文）だけ返す
```

これは [コンテキスト/トークン管理（韓国語）](/ko/dev/ai-agent/context-token-management) の「progressive disclosure」をツール層に降ろしたもの、と捉えると分かりやすいです。

### 読み取り/書き込み分離（重要）

- **Read**: サブエージェント（検索/取得/要約/正規化）
- **Write**: メインエージェント（コメント、状態変更、マージ等）

> [!WARNING]
> 参照専用サブエージェントに書き込み権限を与えると、プロンプトインジェクションや誤動作時の被害が拡大します。

## Context7 から得た雰囲気

Context7 型のドキュメント参照は、通常 **「Resolve」と「Fetch」を分離**します。

- Step 1: `resolveLibraryId` で曖昧な名称を正確な ID に解決
- Step 2: `queryDocs` で「ID + 質問」から必要部分だけ取得

この考え方はドキュメントに限らず、他の MCP 統合にも一般化できます。

- **Progressive disclosure**: 最初は薄く、必要時のみ拡張
- **Actionable payload**: 生 JSON を投げるのではなく、次の行動に使える形（要約/表/チェックリスト）で返す

## Atlassian/GitHub 系に適用すると

### 例 1) PR レビューは本質的に複合取得
- PR メタだけでは判断できません。
- diff/変更ファイル/レビューコメント/CI 状態などが必要です。

サブエージェントはこれらを「複合取得」にまとめ、メインには **変更要約 + リスク + 次アクション**を返します。

### 例 2) Issue/文書は「検索 -> 読み取り」に向いている
- 検索はリスト/スニペット中心。
- 実際の回答は特定項目/セクションの読み取りが必要。

よって「Resolve（検索）-> Fetch（詳細）」に分けるのがトークン/品質両面で有利です。

## なぜ Atlassian/GitHub ベンダがこの種の公式プラグインを提供しない（または難しい）ことがあるのか

ここでいう「upstream」は MCP サーバーのレポジトリではなく、Atlassian/GitHub のような製品ベンダが **サブエージェント隔離パターンを実装した公式プラグイン**を配布するケースを指します。

技術的には十分実現できますが、公式提供には次のような理由で動機が弱かったり、負担が急増することが多いです。

- **ホスト依存**: このパターンは Claude Code など特定ホストの subagent/skill/command UX に深く結びつきます。複数ホスト対応は実装/サポートが指数的に増えがちです。
- **サポート/保守コスト**: ベンダ API 変更だけでなく、ホストのプラグイン API や要約/モード切替のヒューリスティックも追従が必要です。
- **セキュリティ/責任範囲**: 読み取りでも issue/文書/コメントなどは長く、機密度もさまざまです。要約/蒸留過程での漏洩や誤解釈、プロンプトインジェクション連鎖の責任をベンダが負いやすくなります。
- **認証/コンプライアンス**: 顧客ごとにトークン/権限スコープや監査要件が異なり、配布チャネルまで含めると運用難易度が跳ね上がります。
- **プロダクト戦略**: 外部プラグインとして公開するより、製品 UI や自社エージェントに吸収する動機の方が強い場合があります。

補足として、MCP 自体も「コンテキスト交換」までを主目的とし、**要約/キャッシュ/複合取得などのコンテキスト予算管理はホスト/ミドルウェア側で行う**設計なので、このパターンはベンダ公式よりもユーザー/コミュニティのミドルウェアとして実装されやすいです。

## 適用範囲の意見: 「非構造情報取得」MCP のミドル層全般

このアイデアは、直接操作（Write/Actuation）よりも、**非構造な情報を取得（Read）する MCP 統合のミドル層**に特に向きます。

- 非構造データは長くノイジーで、メインコンテキストの汚染が早い
- 多くの質問は「全部見せて」ではなく「要点を探して答えて」

共通テンプレートとしては以下が有効です。

- **Resolve（検索/ポインタ）** → **Fetch（原文）** → **Extract（抽出）** → **Normalize（構造化）** → **Return（summary/detail）**

例（一般形）:
- ドキュメント/Wiki/ガイド/Runbook
- Issue/チケット/レビューコメント/スレッド
- ログ/イベント/アラート
- ファイル/オブジェクトストレージにあるテキスト成果物

## 定量: コンテキスト節約（例）

以下は「直接 MCP 呼び出し」と「サブエージェント経由」を、**メインに注入される文字数**で比較した例です。

| 種別 | 直接 MCP | サブエージェント | 節約 |
|---|---:|---:|---:|
| 文書参照（routing） | 12,800 文字 | 3,800 文字 | 70% |
| 文書参照（hooks） | 15,000 文字 | 3,200 文字 | 79% |
| 単一 Issue | 1,200 文字 | 600 文字 | 50% |
| 検索（10件） | 12,000 文字 | 1,100 文字 | 91% |
| 文書検索（5件） | 3,000 文字 | 2,000 文字 | 33% |
| PR 要約 | 14,500 文字 | 2,500 文字 | 83% |
| PR diff（大） | 30,000 文字 | 3,500 文字 | 88% |
| PR 複合取得 | 59,500 文字 | 3,500 文字 | 94% |

### summary / detail のトレードオフ

- **summary**: 状態確認/俯瞰向け（節約大）
- **detail**: 実装/レビュー向け（節約は減るが作業効率が上がる）

## 長所と短所

### 長所
- メインコンテキストを守り、長時間セッションが可能
- ノイズ除去で判断品質が向上
- 複合取得 + パターン分析で情報がより完全になる

### 短所
- spawn/取得のオーバーヘッドで遅延
- summary では情報が欠ける可能性
- 運用が複雑（モード/上限/ガードレール）

## 実戦ガードレール

- サブエージェントは Read-only に固定（書き込みはメインのみ）
- モード切り替えを明確に
- 呼び出し上限を設定
- tool prefix の allowlist で誤呼び出し防止
- 認証/接続エラーは案内してループを止める

大量出力自体が問題なら、[Script/MCP offloading（韓国語）](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading) と組み合わせるとさらに効きます。

## サンプル構成（プロンプト/スキル/エージェント/コマンド）

> [!NOTE]
> 以下はベンダ非依存の最小サンプルです。

### 1) ディレクトリ構造

```text
mcp-subagent-plugins/
  .claude-plugin/
    marketplace.json

  plugins/
    acme-context7/
      .claude-plugin/plugin.json
      commands/docs.md
      skills/context-docs/SKILL.md
      agents/docs-researcher.md

    acme-github/
      .claude-plugin/plugin.json
      commands/pr.md
      skills/github-lookup/SKILL.md
      agents/github-researcher.md

    acme-atlassian/
      .claude-plugin/plugin.json
      commands/jira.md
      commands/confluence.md
      skills/jira-lookup/SKILL.md
      skills/confluence-lookup/SKILL.md
      agents/jira-researcher.md
      agents/confluence-researcher.md
```

### 2) `plugin.json` サンプル

#### (A) HTTP

```json
{
  "name": "acme-github-plugin",
  "description": "Isolate read-only GitHub lookups via subagents",
  "version": "1.0.0",
  "mcpServers": {
    "acme-github": {
      "type": "http",
      "url": "https://your-mcp-github.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${GITHUB_TOKEN}",
        "Content-Type": "application/json"
      }
    }
  }
}
```

#### (B) stdio

```json
{
  "name": "acme-context7-plugin",
  "description": "Isolate docs lookup via subagents",
  "version": "1.0.0",
  "mcpServers": {
    "acme-context7": {
      "command": "docker",
      "args": [
        "run",
        "-i",
        "--rm",
        "your-context7-image:latest",
        "node",
        "dist/index.js",
        "--transport",
        "stdio",
        "--api-key",
        "${CONTEXT7_API_KEY}"
      ]
    }
  }
}
```

### 3) `commands/*.md` サンプル

```markdown
---
description: Look up a GitHub PR via a subagent
argument-hint: <owner/repo> <pr-number> [query]
---

# /acme-github:pr

...
```

### 4) `skills/*/SKILL.md` サンプル

```markdown
---
name: github-lookup
description: Auto-activate when GitHub lookups are needed
---

Never call MCP tools from main context. Spawn a subagent and return a summary.
```

### 5) `agents/*.md` サンプル

```markdown
---
name: github-researcher
description: Lightweight read-only subagent
model: sonnet
---

Hard rules:
- Read-only
- Prefix allowlist
- Call limits
- summary/detail
```

## 関連

- [MCP Architecture overview](https://modelcontextprotocol.io/docs/concepts/architecture): modelcontextprotocol.io
- [Context7 resolveLibraryId](https://context7.com/docs/agentic-tools/ai-sdk/tools/resolve-library-id): context7.com
- [Context7 queryDocs](https://context7.com/docs/agentic-tools/ai-sdk/tools/query-docs): context7.com
- [コンテキスト/トークン管理（韓国語）](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
