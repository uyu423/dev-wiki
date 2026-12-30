---
title: "NAVER(Line) WORKS IdP SAML SSO 適用ガイド (Next.js)"
description: "NAVER WORKS(LINE WORKS) IdPモードでNext.js App RouterベースのアプリにSAML 2.0 SSOを連携する実践ベストプラクティスガイド"
createdAt: 2026-02-16T14:49:33.821Z
updatedAt: 2026-02-17T10:14:58.364Z
tags: ["naver-works","nodejs","line-works","nextjs","sso","saml"]
---

> [!NOTE]
> NAVER WORKS(LINE WORKS) IdPモードでNext.js App RouterベースのWebアプリケーションにSAML 2.0 SSOを連携する実践ベストプラクティスガイド。

## サブドキュメント

このガイドは分量が多いため、4つのドキュメントに分かれている。

- [実装ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso/implementation): dev/Nodejs/naver-line-works-saml-sso/implementation\
設定モジュール、SAMLプロトコル処理、ACSエンドポイント、ログインエントリポイント実装
- [トラブルシューティング & ローカル開発](/ja/dev/Nodejs/naver-line-works-saml-sso/troubleshooting): dev/Nodejs/naver-line-works-saml-sso/troubleshooting\
NAVER WORKS固有の問題対応、ローカルHTTPS開発環境構成
- [セッション管理 & セキュリティ](/ja/dev/Nodejs/naver-line-works-saml-sso/session-security): dev/Nodejs/naver-line-works-saml-sso/session-security\
JWEセッション管理、セキュリティレイヤー、チェックリスト

---

## 概要

### SAML SSOとは？

**SAML (Security Assertion Markup Language) 2.0**は、異なるドメイン間で認証・認可情報を安全に交換するためのXMLベースの標準プロトコルである。SSO(Single Sign-On)を実現する最も広く使われるエンタープライズ標準の一つだ。

### なぜNAVER WORKS SSOなのか？

NAVER WORKS(旧LINE WORKS)は韓国の企業向けメッセンジャー及びコラボレーションプラットフォームで、**IdP(Identity Provider)モード**をサポートしている。これを活用すると：

- 社員が**NAVER WORKSアカウント一つで**社内WebアプリにログインDeveloper Console
- 別途の会員登録・パスワード管理が不要
- 退職者のアカウント無効化時に**すべての連携アプリへのアクセスが即座に遮断**
- 組織管理者がDeveloper Consoleで**中央集中管理**

### このドキュメントの範囲

```
NAVER WORKS IdP ←→ Next.js App Router (SP)
                    ├── SAML 認証フロー
                    ├── セッション管理 (JWE)
                    └── アクセス制御
```

---

## SAML 2.0 認証原理

### 核心用語

| 用語 | 説明 | 例 |
|------|------|------|
| **IdP** (Identity Provider) | ユーザー認証を担当するシステム | NAVER WORKS |
| **SP** (Service Provider) | 認証を委任するアプリケーション | Next.js Webアプリ |
| **Assertion** | ユーザー情報を含むXMLドキュメント | NameID, SessionIndex等 |
| **ACS** (Assertion Consumer Service) | SPでSAML Responseを受け取るエンドポイント | `/auth/callback` |
| **Entity ID** (Issuer) | IdP/SP各自の一意識別子 | `https://your-domain.com` |
| **Binding** | SAMLメッセージの伝達方式 | HTTP-POST, HTTP-Redirect |

### SP-Initiated SSOフロー

NAVER WORKS IdPモードで最も一般的なパターンは**SP-Initiated SSO**だ。ユーザーがSP(我々のアプリ)に先にアクセスすると、SPがIdPに認証を要求する方式である。

```mermaid
sequenceDiagram
    participant User as ユーザー
    participant SP as Next.js App (SP)
    participant IdP as NAVER WORKS (IdP)

    User->>SP: 1. 保護されたページにアクセス
    SP-->>SP: 2. セッション確認 → なし

    SP->>SP: 3. AuthnRequest XML生成
    Note right of SP: Issuer, ACS URL,<br/>NameIDPolicy含む

    SP->>IdP: 4. 302 Redirect + SAMLRequest
    Note over SP,IdP: GET /saml2/idp/{domain}<br/>?SAMLRequest={Deflate+Base64}

    IdP-->>IdP: 5. SAMLRequest検証
    IdP->>User: 6. ログインページ表示

    User->>IdP: 7. NAVER WORKSアカウントでログイン
    IdP-->>IdP: 8. 認証成功 → SAML Response生成
    Note left of IdP: 電子署名含む<br/>(IdP証明書)

    IdP->>SP: 9. POST /auth/callback<br/>SAMLResponse={Base64}
    Note over IdP,SP: HTTP-POST Binding または<br/>HTTP-Redirect Binding

    SP-->>SP: 10. 署名検証 + プロフィール抽出
    SP-->>SP: 11. JWEセッショントークン生成
    SP-->>SP: 12. httpOnly Cookie設定

    SP->>User: 13. 303 Redirect → 元のページ
    User->>SP: 14. ページリクエスト (GET + Cookie)
    SP-->>SP: 15. セッション確認 → 有効
    SP->>User: 16. ページレンダリング
```

### AuthnRequest構造 (SP → IdP)

```xml
<saml2p:AuthnRequest
    xmlns:saml2p="urn:oasis:names:tc:SAML:2.0:protocol"
    AssertionConsumerServiceURL="https://your-domain.com/auth/callback"
    ID="{一意ID}"
    IssueInstant="2025-01-15T07:42:35Z"
    ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"
    Version="2.0">
    <saml2:Issuer
        xmlns:saml2="urn:oasis:names:tc:SAML:2.0:assertion">
        https://your-domain.com
    </saml2:Issuer>
    <saml2p:NameIDPolicy
        Format="urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified"/>
</saml2p:AuthnRequest>
```

### SAML Response構造 (IdP → SP)

```mermaid
graph TD
    subgraph "SAML Response"
        R["Response"] --> I["Issuer"]
        R --> SIG["Signature<br/>URI='' (ドキュメント全体)"]
        R --> ST["Status<br/>(Success)"]
        R --> A["Assertion"]

        A --> AI["Issuer"]
        A --> SUB["Subject"]
        A --> COND["Conditions"]
        A --> AUTH["AuthnStatement"]

        SUB --> NID["NameID<br/>(ユーザーメール)"]
        SUB --> SC["SubjectConfirmation"]

        COND --> NB["NotBefore"]
        COND --> NOA["NotOnOrAfter"]
        COND --> AUD["Audience<br/>(SP Entity ID)"]

        AUTH --> SI["SessionIndex"]
    end

    style R fill:#4A90D9,color:#fff
    style SIG fill:#FF6B6B,color:#fff
    style A fill:#50C878,color:#fff
    style NID fill:#FFB347,color:#000
```

```xml
<saml2p:Response Destination="https://your-domain.com/auth/callback"
    ID="{NAVER WORKS発行ID}"
    InResponseTo="{AuthnRequest ID}"
    IssueInstant="2025-01-15T07:42:27.614Z" Version="2.0">
  <saml2:Issuer>https://auth.worksmobile.com/saml2/{domain}</saml2:Issuer>
  <Signature xmlns="http://www.w3.org/2000/09/xmldsig#">...</Signature>
  <saml2p:Status>
    <saml2p:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/>
  </saml2p:Status>
  <saml2:Assertion ID="{ID}" IssueInstant="..." Version="2.0">
    <saml2:Subject>
      <saml2:NameID Format="unspecified">user@company.com</saml2:NameID>
      <saml2:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">
        <saml2:SubjectConfirmationData
            InResponseTo="{AuthnRequest ID}"
            NotOnOrAfter="{有効期限}"
            Recipient="https://your-domain.com/auth/callback"/>
      </saml2:SubjectConfirmation>
    </saml2:Subject>
    <saml2:Conditions NotBefore="{開始}" NotOnOrAfter="{終了}">
      <saml2:AudienceRestriction>
        <saml2:Audience>https://your-domain.com</saml2:Audience>
      </saml2:AudienceRestriction>
    </saml2:Conditions>
    <saml2:AuthnStatement AuthnInstant="..." SessionIndex="{セッションID}">
      <saml2:AuthnContext>
        <saml2:AuthnContextClassRef>
            urn:oasis:names:tc:SAML:2.0:ac:classes:Password
        </saml2:AuthnContextClassRef>
      </saml2:AuthnContext>
    </saml2:AuthnStatement>
  </saml2:Assertion>
</saml2p:Response>
```

---

## NAVER WORKS IdPの特性

NAVER WORKSは標準SAML 2.0に準拠しているが、他のIdP(Google Workspace, Okta, Azure AD等)と比較していくつかの**固有の特性**がある。これを事前に把握しないと、連携過程で予期しないエラーに遭遇する。

### 一般的なIdPとの違い

| 項目 | 一般的なIdP (Google, Okta等) | NAVER WORKS |
|------|-------------------------------|-------------|
| **Signature Reference URI** | `URI="#responseId"` (特定ノード) | `URI=""` (ドキュメント全体) |
| **署名位置** | ResponseまたはAssertion個別 | **Responseレベルのみ** |
| **Assertion署名** | 個別署名含む | 不含 |
| **SignatureMethod** | SHA-256 (`rsa-sha256`) | **SHA-1 (`rsa-sha1`)** |
| **CanonicalizationMethod** | `xml-c14n-20010315` | `xml-c14n-20010315#WithComments` |
| **NameID Format** | 多様 (email, persistent等) | `unspecified` 固定 |
| **NameID値** | 設定により異なる | ユーザーのNAVER WORKS ID (メール) |
| **Protocol Binding** | 主にHTTP-POST | HTTP-POST + HTTP-Redirect両方使用 |

> [!WARNING]
> **核心的な注意:** 空のSignature Reference URI (`URI=""`)は最大の差別点であり、**最も多くの問題を引き起こす特性**である。XML Digital Signature仕様(RFC 3275)で`URI=""`は完全に有効だが、多くのSAMLライブラリがこれを処理できない。詳細は[トラブルシューティング](/ja/dev/Nodejs/naver-line-works-saml-sso/troubleshooting)ドキュメントを参照。

### Protocol Bindingの分岐

NAVER WORKSはAuthnRequestの`ProtocolBinding`設定により応答方式が異なる：

```mermaid
graph TD
    A["AuthnRequestのProtocolBinding"] --> B{"値確認"}
    B -->|"HTTP-POST"| C["POST /auth/callback<br/>Body: SAMLResponse=Base64"]
    B -->|"その他 or 未指定"| D["GET /auth/callback<br/>?SAMLResponse=Deflate+Base64"]

    style C fill:#50C878,color:#fff
    style D fill:#FFB347,color:#000
```

**ACSエンドポイントは必ずGETとPOST両方を処理しなければならない。**

---

## 技術スタック及び依存関係

### コアパッケージ

```json
{
  "dependencies": {
    "@node-saml/node-saml": "^5.1.0",
    "xml-crypto": "^6.1.2",
    "@xmldom/xmldom": "^0.8.11",
    "jose": "^6.1.3"
  }
}
```

| パッケージ | 役割 | 備考 |
|--------|------|------|
| `@node-saml/node-saml` | SAMLプロトコル処理 (1次) | AuthnRequest生成、Response検証 |
| `xml-crypto` | XML電子署名検証 (Fallback) | `URI=""`サポート |
| `@xmldom/xmldom` | XML DOMパース | Fallbackパスで使用 |
| `jose` | JWEトークン生成/検証 | セッション管理 |

### なぜxml-cryptoが別途必要なのか？

```mermaid
graph LR
    subgraph "依存関係"
        A["@node-saml/node-saml"] -->|内部依存| B["xml-crypto"]
        A -->|内部依存| C["@xmldom/xmldom"]
    end

    subgraph "pnpm環境"
        D["xml-crypto<br/>(直接依存)"]
        E["@xmldom/xmldom<br/>(直接依存)"]
    end

    B -.->|"pnpmはホイスティングしない<br/>直接import不可"| D
    C -.->|"pnpmはホイスティングしない<br/>直接import不可"| E

    style D fill:#FF6B6B,color:#fff
    style E fill:#FF6B6B,color:#fff
```

`node-saml`はすでに`xml-crypto`と`@xmldom/xmldom`に依存しているが、**pnpmのstrict依存性ポリシー**のため、他のパッケージの内部依存を直接importできない。Fallback検証パスでこれらのパッケージを直接使用するため、`dependencies`に明示的に追加する必要がある。

```bash
pnpm add xml-crypto @xmldom/xmldom
```

> [!NOTE]
> npmやyarnを使用する場合、ホイスティングにより別途インストールなしでimport可能な場合があるが、明示的に追加するのが安全である。

---

## アーキテクチャ設計

### 推奨ファイル構造

```
src/
├── lib/auth/
│   ├── config.ts        # 環境変数ベースの設定 (SAML, セッション, アクセス制御)
│   ├── saml.ts          # SAMLプロトコル (AuthnRequest, Response検証)
│   └── session.ts       # JWEセッション管理 (生成, 読取, 削除, 更新)
├── app/(auth)/
│   └── auth/
│       ├── login/page.tsx      # SSOエントリポイント (Server Component)
│       ├── callback/route.ts   # ACSエンドポイント (GET + POST)
│       ├── logout/route.ts     # ログアウト + SLO
│       └── error/page.tsx      # 認証エラーページ
└── app/(protected)/
    └── layout.tsx              # 認証ゲート (セッション確認)
```

### 認証フロー詳細

```mermaid
graph TD
    A["ユーザー: 保護されたページにアクセス"] --> B{"セッションCookie<br/>存在?"}

    B -->|Yes| C{"JWE復号<br/>成功?"}
    C -->|Yes| D{"有効期限<br/>有効?"}
    D -->|Yes| E["ページレンダリング"]
    C -->|No| F["セッション削除"]
    D -->|No| F

    B -->|No| G["redirect → /auth/login"]
    F --> G

    G --> H["Login Page<br/>(Server Component)"]
    H --> I{"既存セッション?"}
    I -->|Yes| J["redirect → 元のページ"]
    I -->|No| K["SAML AuthnRequest生成"]

    K --> L["redirect → NAVER WORKS IdP"]
    L --> M["ユーザー: NAVER WORKSログイン"]
    M --> N["IdP → POST/GET /auth/callback"]

    N --> O{"SAML Response<br/>検証"}
    O -->|"node-saml成功"| P["プロフィール抽出"]
    O -->|"URI='' エラー"| Q["xml-crypto<br/>Fallback検証"]
    Q -->|成功| P
    Q -->|失敗| R["redirect → /auth/error"]
    O -->|その他エラー| R

    P --> S["JWEセッショントークン生成"]
    S --> T["303 Redirect + Set-Cookie"]
    T --> E

    style E fill:#50C878,color:#fff
    style R fill:#FF6B6B,color:#fff
    style Q fill:#FFB347,color:#000
```

### レイヤー分離原則

```mermaid
graph TB
    subgraph "Route Layer — HTTPリクエスト/レスポンス"
        L1["login/page.tsx"]
        L2["callback/route.ts"]
        L3["logout/route.ts"]
        L4["layout.tsx (auth gate)"]
    end

    subgraph "Auth Library — 認証ロジック"
        M1["config.ts"]
        M2["saml.ts"]
        M3["session.ts"]
    end

    subgraph "External Packages"
        E1["@node-saml"]
        E2["xml-crypto"]
        E3["jose"]
    end

    L1 --> M2
    L1 --> M3
    L2 --> M2
    L2 --> M3
    L3 --> M2
    L3 --> M3
    L4 --> M3

    M2 --> M1
    M3 --> M1
    M2 --> E1
    M2 --> E2
    M3 --> E3

    style L1 fill:#4A90D9,color:#fff
    style L2 fill:#4A90D9,color:#fff
    style L3 fill:#4A90D9,color:#fff
    style L4 fill:#4A90D9,color:#fff
    style M1 fill:#7B68EE,color:#fff
    style M2 fill:#7B68EE,color:#fff
    style M3 fill:#7B68EE,color:#fff
```

RouteハンドラーはHTTPリクエスト/レスポンスのみを担当し、認証ロジックは`lib/auth/`に委任する。この分離のおかげで：

- SAMLライブラリ交換時にRouteハンドラーの修正が不要
- セッションストレージ変更(Cookie → Redis等)時に`session.ts`のみ修正
- ユニットテストが容易

---

## 参考資料

### NAVER WORKS公式ドキュメント

- [SSO IdP - SAML Apps登録](https://developers.worksmobile.com/kr/docs/sso-idp-register): developers.worksmobile.com
- [SSO IdP - SAML Request](https://developers.worksmobile.com/kr/docs/sso-idp-request): developers.worksmobile.com
- [SSO IdP - SAML Response](https://developers.worksmobile.com/kr/docs/sso-idp-response): developers.worksmobile.com

### SAML標準仕様

- [OASIS SAML 2.0 Core Specification](http://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf): docs.oasis-open.org
- [RFC 3275 - XML Signature Syntax and Processing](https://www.rfc-editor.org/rfc/rfc3275): rfc-editor.org
- [SAML 2.0 Bindings (HTTP-POST, HTTP-Redirect)](http://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf): docs.oasis-open.org

### ライブラリ

- [@node-saml/node-saml](https://github.com/node-saml/node-saml): github.com
- [xml-crypto](https://github.com/node-saml/xml-crypto): github.com
- [jose (JWE/JWT)](https://github.com/panva/jose): github.com

## 関連ドキュメント

- [NodemailerでWorksMobile SMTPメール送信設定](/ko/dev/Nodejs/nodemailer-worksmobile-smtp): dev/Nodejs/nodemailer-worksmobile-smtp
