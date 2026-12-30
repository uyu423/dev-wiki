---
title: "NAVER WORKS SAML SSO トラブルシューティング"
description: "署名の URI 空値、405、Cookie 欠落など連携で出会う問題の原因と解決策、ローカル HTTPS 開発環境の構成方法をまとめる。"
createdAt: 2026-02-16T14:52:35.293Z
updatedAt: 2026-02-16T14:52:35.293Z
tags: ["nextjs","troubleshooting","naver-works","line-works","saml","sso"]
---

> [!NOTE]
> [NAVER WORKS IdP SAML SSO適用ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso)のサブドキュメント。NAVER WORKS固有の問題対応とローカルHTTPS開発環境構成を扱う。

---

## Issue 1: `signature reference uri not found`

### 症状

```text
TypeError: signature reference uri not found
  at assertRequired (node-saml/lib/utility.js:10:15)
  at getVerifiedXml (node-saml/lib/xml.js:84:38)
```

SAML Response受信は成功するが、署名検証段階でエラー発生。

### 原因

NAVER WORKS IdPが生成するSAML ResponseのXML Signatureで**`<Reference URI="">`を使用**している。

```xml
<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">
  <SignedInfo>
    <Reference URI="">  <!-- 空URI = ドキュメント全体を署名 -->
      <Transforms>
        <Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature" />
      </Transforms>
      <DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1" />
      <DigestValue>...</DigestValue>
    </Reference>
  </SignedInfo>
</Signature>
```

XML Digital Signature仕様(RFC 3275)で`URI=""`は**「ドキュメント全体を署名対象とする」**という意味で有効である。しかし`node-saml`の`getVerifiedXml`関数がこれを処理できない：

```javascript
// node-saml/lib/xml.js (v5.1.0)
const refUri = ref.uri                                         // ""
const refId = refUri[0] === '#' ? refUri.substring(1) : refUri // ""
assertRequired(refId, 'signature reference uri not found')     // "" → throw!
```

`xml-crypto`(node-samlの内部依存)は`URI=""`を正常処理するが、**node-samlのラッパーコードで空文字列をfalsyと判定**してエラーを投げる。

### 試したが失敗したアプローチ

| アプローチ | なぜ失敗するか |
|------|-------------|
| `wantAssertionsSigned: false` | 署名が**ない時**の許可可否を制御するだけで、署名が**あるのに検証失敗**する場合は解決不可 |
| XMLで`URI=""`を`URI="#id"`に修正 | `<SignedInfo>`の正規化(canonicalization)結果が変わり**署名検証自体が失敗** |

> [!WARNING]
> XML Signatureで署名は元の`<SignedInfo>`に対して計算されたものなので、URI値を変えると正規化結果が変わり検証が必ず失敗する。

### 解決: xml-crypto直接検証Fallback

`node-saml`が失敗したら`xml-crypto`で直接署名を検証し、DOMパースでプロフィールを抽出するfallbackパスを追加する。詳細な実装は[実装ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso/implementation)の「SAML Response検証 (2段階Fallback)」セクション参照。

```typescript
export async function validateSAMLResponse(body) {
  try {
    return await standardValidation(body)  // 1次: node-saml
  } catch (error) {
    if (error.message === 'signature reference uri not found') {
      return validateWithEmptyURI(body.SAMLResponse)  // 2次: xml-crypto
    }
    throw error
  }
}
```

### 教訓

- `node-saml`は広く使われているが、NAVER WORKSのように`URI=""`を使用するIdPとの互換性問題がある
- `xml-crypto`は`URI=""`を正しく処理する。node-samlが失敗した時のfallbackとして使用可能
- Fallbackパスではnode-samlが行っていた検証(Status, Conditions, Audience)を直接実装する必要がある

---

## Issue 2: SAML Callback 405 Method Not Allowed

### 症状

```text
/auth/callback?SAMLResponse=xVdZk6pKEn... 405 in 728ms
```

NAVER WORKSで認証後、コールバックURLに戻る時に405エラー発生。

### 原因

Route Handlerに`POST`のみ定義されていた。NAVER WORKS IdPは場合によってSAMLResponseを**GETクエリパラメータ**で伝達する (HTTP Redirect Binding)。

```typescript
// 問題コード: POSTのみ存在
export async function POST(request: NextRequest) { ... }
```

### 解決

GETハンドラーを追加し、POST/GET共通ロジックを`handleSAMLCallback`に抽出する。

```typescript
async function handleSAMLCallback(
  request: NextRequest,
  samlResponse: string,
  relayState: string | null
) {
  // 共通検証 + セッション生成 + リダイレクト
}

// HTTP Redirect Binding
export async function GET(request: NextRequest) {
  const samlResponse = request.nextUrl.searchParams.get('SAMLResponse')
  const relayState = request.nextUrl.searchParams.get('RelayState')
  return await handleSAMLCallback(request, samlResponse, relayState)
}

// HTTP POST Binding
export async function POST(request: NextRequest) {
  const formData = await request.formData()
  const samlResponse = formData.get('SAMLResponse')
  const relayState = formData.get('RelayState')
  return await handleSAMLCallback(request, samlResponse, relayState)
}
```

### 教訓

> [!WARNING]
> SAML SPを実装する際、ACSエンドポイントは**POSTとGET両方**を処理しなければならない。IdPごとにバインディング方式が異なり、同じIdPも状況に応じて異なるバインディングを使用する場合がある。

---

## Issue 3: セッションCookieがリダイレクト応答に欠落

### 症状

SAML認証は成功するが、保護されたページへリダイレクト後、再びログインページに戻る。セッションが維持されない。

```text
POST /auth/callback → 307 /admin → 307 /auth/login → SAML再リクエスト (無限ループ)
```

### 原因

**原因1:** `cookies().set()` (Next.js `next/headers` API)でCookieを設定した後、`NextResponse.redirect()`を返すと、**Cookieがリダイレクト応答に含まれない場合**がある。

```typescript
// 問題コード
await createSession(user)  // 内部でcookies().set()呼び出し
return NextResponse.redirect(new URL('/admin', baseUrl))  // Cookie欠落
```

**原因2:** `NextResponse.redirect()`のデフォルトステータスコードは**307 (Temporary Redirect)**で、307はHTTPメソッドを保持する。POSTコールバックで307リダイレクトすると、次のページにもPOSTでリクエストが行く。

### 解決

1. **リダイレクト応答オブジェクトにCookieを直接設定** (`response.cookies.set()`)
2. **303 See Other**使用 (POST → GET変換)

```typescript
// セッショントークンを直接生成
const { token, exp } = await createSessionToken(user)

// 303リダイレクト + Cookieを応答に直接設定
const response = NextResponse.redirect(
  new URL(callbackUrl, baseUrl),
  303  // POST → GET変換
)
response.cookies.set('auth_session', token, {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  expires: new Date(exp * 1000),
})
return response
```

### 教訓

- Next.js App RouterのRoute Handlerで`cookies().set()` + `NextResponse.redirect()`の組み合わせは**Cookie欠落のリスク**がある。リダイレクト応答に`response.cookies.set()`で直接設定するのが安全。
- SAML POSTコールバックでリダイレクトする時は必ず**303 See Other**を使用すべきである。307はPOSTを維持し、予期しない動作を引き起こす。

---

## Issue 4: `callbackUrl is required`

### 症状

```text
TypeError: callbackUrl is required
  at SAML.initialize (node-saml/lib/saml.js:51:38)
```

ログインページアクセス時にSAMLクライアント初期化失敗。

### 原因

`.env.local`にSAML関連環境変数がなかった。`SAML_CALLBACK_URL`が空文字列の場合、`node-saml`が初期化時点でエラーを投げる。

### 解決

環境変数ファイルに必須値をすべて追加し、サーバー起動時に`validateConfig()`で欠落をチェックする。

---

## Issue 5: Next.js Cross-Origin警告

### 症状

```text
⚠ Cross origin request detected from local.your-domain.com to /_next/* resource.
```

ローカルnginxプロキシ(`local.your-domain.com`) → Next.js devサーバー(`localhost:3000`)にプロキシする時に発生。

### 解決

`next.config.ts`に許可ドメインを追加：

```typescript
const nextConfig: NextConfig = {
  allowedDevOrigins: ['local.your-domain.com'],
}
```

---

## ローカル開発環境

SAML SSOは**HTTPS**が必須である。ローカルでHTTPS環境を構成する方法。

### 構成図

```mermaid
graph LR
    B["ブラウザ"] -->|443| N["Docker nginx<br/>(SSL終端)"]
    N -->|3000| D["Next.js<br/>dev server"]

    style B fill:#4A90D9,color:#fff
    style N fill:#50C878,color:#fff
    style D fill:#FFB347,color:#000
```

### Step 1: 自己署名SSL証明書生成

```bash
mkdir -p certs/local

openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
  -keyout certs/local/local.your-domain.com.key \
  -out certs/local/local.your-domain.com.crt \
  -subj "/C=KR/ST=Seoul/L=Seoul/O=YourCompany/CN=local.your-domain.com" \
  -addext "subjectAltName=DNS:local.your-domain.com"
```

### Step 2: macOSキーチェーンに信頼登録

```bash
sudo security add-trusted-cert -d -r trustRoot \
  -k /Library/Keychains/System.keychain \
  certs/local/local.your-domain.com.crt
```

### Step 3: /etc/hosts

```text
127.0.0.1 local.your-domain.com
```

### Step 4: Docker nginx SSLプロキシ

```yaml
# docker-compose.local-nginx.yml
services:
  local-nginx:
    image: nginx:alpine
    container_name: local-nginx-proxy
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./docker-compose.local-nginx.conf:/etc/nginx/nginx.conf:ro
      - ./certs/local:/etc/nginx/certs:ro
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

### Step 5: Next.js設定

```typescript
// next.config.ts
const nextConfig: NextConfig = {
  allowedDevOrigins: ['local.your-domain.com'],
}
```

### Step 6: ローカル環境変数

```env
# .env.local
SAML_ENTRY_POINT=https://auth.worksmobile.com/saml2/idp/{your-domain}
SAML_ISSUER=https://local.your-domain.com
SAML_CALLBACK_URL=https://local.your-domain.com/auth/callback
SAML_CERT_PATH=./certs/saml-idp.pem
SAML_RESPONSE_ISSUER=https://auth.worksmobile.com/saml2/{your-domain}
AUTH_SECRET={最低32文字}
ALLOW_DEV_AUTH_BYPASS=true
```

> [!WARNING]
> NAVER WORKS Developer Consoleで`https://local.your-domain.com/auth/callback`をACS URLとして登録しなければ、実際のSAMLフローが動作しない。

### 実行

```bash
pnpm dev                                                # Next.js (localhost:3000)
docker compose -f docker-compose.local-nginx.yml up -d   # nginx SSLプロキシ
# https://local.your-domain.com にアクセス
```

---

## NAVER WORKS SAML Response特異事項まとめ

| 項目 | 一般的なIdP | NAVER WORKS |
|------|-------------|-------------|
| Signature Reference URI | `URI="#responseId"` | `URI=""` (ドキュメント全体) |
| 署名位置 | ResponseまたはAssertion | Responseレベルのみ |
| Assertion署名 | 個別署名含む | 不含 |
| SignatureMethod | SHA-256 | **SHA-1** (`rsa-sha1`) |
| CanonicalizationMethod | `xml-c14n-20010315` | `xml-c14n-20010315#WithComments` |

## 関連ドキュメント

- [NAVER WORKS IdP SAML SSO適用ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso): dev/Nodejs/naver-line-works-saml-sso
- [実装ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso/implementation): dev/Nodejs/naver-line-works-saml-sso/implementation
- [セッション管理 & セキュリティ](/ja/dev/Nodejs/naver-line-works-saml-sso/session-security): dev/Nodejs/naver-line-works-saml-sso/session-security
- [NodemailerでWorksMobile SMTPメール送信設定](/ko/dev/Nodejs/nodemailer-worksmobile-smtp): dev/Nodejs/nodemailer-worksmobile-smtp
