---
title: "requarks-wiki-mcp — Wiki.js MCP Server"
description: "AIエージェントがWiki.jsインスタンスをナレッジベースとして活用できるMCPサーバー。29ツール（読取19+書込10）、3つの内蔵リソース、多重安全機構、LLMフレンドリーなエラー処理。"
createdAt: 2026-02-16T13:42:21.116Z
updatedAt: 2026-02-17T10:14:52.365Z
tags: ["mcp","typescript","wikijs","claude-code","ai-agent","knowledge-base","graphql"]
---

> [!NOTE]
> [Wiki.js](https://js.wiki/)インスタンスをAIエージェントのナレッジベースとして活用できるMCPサーバー。\
> AIエージェントがウィキページの検索、閲覧、作成、更新、削除をWiki.js GraphQL API経由で実行できるようにブリッジする。

> [!WARNING]
> この記事はもともと必要な方々の助けになるよう[Wiki.js公式Discussions](https://github.com/requarks/wiki/discussions)に投稿しましたが、不明な理由で削除されたため、ここに改めて記載します。

## 概要

**requarks-wiki-mcp**は、Claude CodeやClaude DesktopなどのMCPクライアントからWiki.jsをナレッジベースとして活用できるように設計されたMCPサーバーです。

| 項目 | 値 |
|------|------|
| パッケージ名 | `@yowu-dev/requarks-wiki-mcp` |
| バージョン | v0.3.1 |
| ライセンス | MIT |
| Node.js | 20+ |
| 転送方式 | stdio (stdin/stdout) |
| GitHub | [uyu423/requarks-wiki-mcp](https://github.com/uyu423/requarks-wiki-mcp) |
| npm | [@yowu-dev/requarks-wiki-mcp](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp) |

### 主な特徴

- **29のMCPツール**: 読取19 + 書込10
- **包括的なWiki.jsカバレッジ**: ページ、コメント、タグ、アセット、ユーザー、ナビゲーション、システム情報
- **多重安全機構**: 書込デフォルト無効、確認トークン、ドライラン、パス制限
- **LLMフレンドリーなエラー処理**: 型ベースのエラー分類 + 修正方法ガイド付き
- **セキュリティ強化**: 機密フィールドフィルタリング、URL検証、入力長制限、timing-safeトークン比較
- **HTTP耐障害性**: タイムアウト、指数バックオフリトライ、リクエスト相関ID

## アーキテクチャ

```mermaid
graph LR
    A[MCP Client] -->|stdio| B[requarks-wiki-mcp]
    B -->|GraphQL| C[Wiki.js]
    B --> D[Safety Layer]
    D --> E{Mutations Enabled?}
    E -->|No| F[Reject]
    E -->|Yes| G{Token Valid?}
    G -->|No| F
    G -->|Yes| H{Path Allowed?}
    H -->|No| F
    H -->|Yes| I{Dry Run?}
    I -->|Yes| J[Preview Only]
    I -->|No| K[Execute Mutation]
    K --> L[Audit Log]
    J --> L
```

## インストールと設定

### 前提条件

1. **Node.js 20+** インストール済み
2. **Wiki.jsインスタンス**にアクセス可能
3. **Wiki.js APIキー(JWT)** を作成
   - Wiki.js管理画面で `Administration → API` に移動
   - APIアクセスを有効にし、APIキーを作成

### MCPクライアント設定

Claude Codeで使用するには、`~/.claude.json`の`mcpServers`フィールドに追加します。

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "npx",
      "args": ["-y", "@yowu-dev/requarks-wiki-mcp@latest"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_MUTATIONS_ENABLED": "true",
        "WIKI_MUTATION_DRY_RUN": "false"
      }
    }
  }
}
```

### 環境変数

| 変数 | 必須 | デフォルト | 説明 |
|------|------|-----------|------|
| `WIKI_BASE_URL` | Yes | - | Wiki.jsベースURL |
| `WIKI_API_TOKEN` | Yes | - | Wiki.js APIキーJWT |
| `WIKI_GRAPHQL_PATH` | No | `/graphql` | GraphQLエンドポイントパス |
| `WIKI_DEFAULT_LOCALE` | No | `en` | デフォルトロケール |
| `WIKI_DEFAULT_EDITOR` | No | `markdown` | デフォルトエディタ |
| `WIKI_MUTATIONS_ENABLED` | No | `false` | 書込ツール有効化 |
| `WIKI_MUTATION_CONFIRM_TOKEN` | No | (空) | 書込追加安全機構トークン |
| `WIKI_MUTATION_DRY_RUN` | No | `true` | ドライランモード |
| `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` | No | (空) | 書込許可パスプレフィックス |
| `WIKI_HTTP_TIMEOUT_MS` | No | `15000` | HTTPタイムアウト (ms) |
| `WIKI_HTTP_MAX_RETRIES` | No | `2` | 読取失敗最大リトライ回数 |

## 読取ツール (19)

### ページツール

| ツール | 説明 |
|--------|------|
| `wikijs_search_pages` | ウィキページ全文検索 |
| `wikijs_list_pages` | ロケールフィルタ・ソートでページ一覧 |
| `wikijs_get_page_by_path` | パス+ロケールでページ本文取得 |
| `wikijs_get_page_by_id` | 数値IDでページ本文取得 |
| `wikijs_get_page_tree` | サイト階層ブラウズ |
| `wikijs_get_page_history` | ページ編集履歴 |
| `wikijs_get_page_version` | 特定バージョンの本文取得 |
| `wikijs_get_page_links` | ページリンク関係（ナレッジグラフ） |

### タグ・コメント・システムツール

| ツール | 説明 |
|--------|------|
| `wikijs_list_tags` | 全タグ一覧 |
| `wikijs_search_tags` | タグ検索 |
| `wikijs_list_comments` | ページのコメント一覧 |
| `wikijs_get_comment` | IDでコメント取得 |
| `wikijs_get_system_info` | Wiki.jsバージョン、DB情報 |
| `wikijs_get_navigation` | ナビゲーションツリー |
| `wikijs_get_site_config` | サイト設定（非機密） |
| `wikijs_list_assets` | アセット一覧 |
| `wikijs_list_asset_folders` | アセットフォルダ一覧 |
| `wikijs_get_current_user` | 現在の認証ユーザー |
| `wikijs_search_users` | ユーザー検索 |

## 書込ツール (10)

> [!WARNING]
> 書込ツールは`WIKI_MUTATIONS_ENABLED=true`の場合のみ有効。

| ツール | 説明 |
|--------|------|
| `wikijs_create_page` | 新規ページ作成 |
| `wikijs_update_page` | 既存ページ更新 |
| `wikijs_delete_page` | ページ削除 |
| `wikijs_move_page` | ページ移動/リネーム |
| `wikijs_restore_page` | 前バージョンに復元 |
| `wikijs_create_comment` | コメント作成 |
| `wikijs_update_comment` | コメント更新 |
| `wikijs_delete_comment` | コメント削除 |
| `wikijs_update_tag` | タグのslug/title更新 |
| `wikijs_delete_tag` | 全ページからタグ削除 |

## 書込安全機構

意図しない書込を防止するための4段階安全機構:

1. **グローバル無効化**（デフォルト）: `WIKI_MUTATIONS_ENABLED=false`
2. **確認トークン**: `WIKI_MUTATION_CONFIRM_TOKEN`設定時、一致する`confirm`値が必要
3. **パス制限**: `WIKI_ALLOWED_MUTATION_PATH_PREFIXES`で書込可能パスを制限
4. **ドライラン**: `WIKI_MUTATION_DRY_RUN=true`でプレビューのみ返却

全ての書込試行は構造化JSONでstderrに監査ログ出力。機密情報は自動的に`[REDACTED]`処理。

## MCPリソース

このサーバーは3つの内蔵リソースを提供します。LLMがこれらのリソースを読み取り、Wiki.jsのMarkdown構文やダイアグラム作成、権限の問題を自己解決できます。

| リソースURI | 説明 |
|------------|------|
| `wikijs://markdown-guide` | Wiki.js Markdown構文ガイド（CommonMark/GFM + 拡張機能） |
| `wikijs://mermaid-guide` | Wiki.jsバンドルMermaid 8.8.2ダイアグラム構文ガイド（対応9種ダイアグラム、非対応機能の警告、バージョン制限事項） |
| `wikijs://api-permissions-guide` | API権限モデル、エラーコード、自己診断ガイド |

## セキュリティガイド

> [!CAUTION]
> APIトークンはサーバー側でのみ保管し、クライアントに公開しないでください。

- 読取専用で開始: `WIKI_MUTATIONS_ENABLED=false`を維持
- ドライランで先にテスト
- プロダクションでは強力なランダム確認トークンを使用
- `WIKI_ALLOWED_MUTATION_PATH_PREFIXES`で書込範囲を最小化

## 活用例: Claude Code Skillの作成

このMCPサーバーをより効果的に活用するには、自分の環境に合わせた独自のClaude Code Skillを作成して使用することを推奨します。

> [!TIP]
> Skillサンプルは[このGist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd)で確認できます。

## 関連ドキュメント

- [GitHub Repository](https://github.com/uyu423/requarks-wiki-mcp): github.com/uyu423
- [npm Package](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp): npmjs.com
- [Skillサンプル Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd): gist.github.com/uyu423
