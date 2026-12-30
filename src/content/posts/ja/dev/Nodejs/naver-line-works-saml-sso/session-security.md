---
title: "NAVER WORKS SAML SSO セッション管理とセキュリティ"
description: "メールアドレスなどを含むセッションを JWT ではなく JWE にする理由と、CSRF 対策、監査ログ、総合チェックリストを扱う。"
createdAt: 2026-02-16T14:53:36.763Z
updatedAt: 2026-02-16T14:53:36.763Z
tags: ["saml","naver-works","security","session","jwe","sso","line-works"]
---

> [!NOTE]
> [NAVER WORKS IdP SAML SSO適用ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso)のサブドキュメント。JWEベースのセッション管理とセキュリティレイヤー設計を扱う。

---

## セッション管理

### JWE vs JWT — なぜJWEなのか？

```mermaid
graph LR
    subgraph "JWT - Signed Only"
        A["Header.Payload.Signature"]
        A1["完全性保証"]
        A2["内容露出"]
    end

    subgraph "JWE - Encrypted"
        B["Header.Key.IV.Ciphertext.Tag"]
        B1["完全性保証"]
        B2["内容非公開"]
    end

    style A2 fill:#FF6B6B,color:#fff
    style B2 fill:#50C878,color:#fff
```

| 比較 | JWT (JWS) | JWE |
|------|-----------|-----|
| トークン内容 | Base64デコードで誰でも読取可能 | 暗号化されキーなしで読取不可 |
| 適合する場合 | 公開可能な情報 (例: 公開プロフィール) | 機密情報 (メール, セッションデータ) |
| セッショントークン用途 | メール、NameIDが露出 | **メール、NameIDが保護される** |

SAML SSOセッションにはユーザーメール、NameID等の機密情報が含まれるため、**JWE(暗号化)**が適切である。

### セッショントークン実装

```typescript
import { EncryptJWT, jwtDecrypt } from 'jose'

interface SessionUser {
  email: string
  nameID: string
  sessionIndex?: string
  attributes?: Record<string, string>
}

// SHA-256で256-bit暗号化キー導出
async function getEncryptionKey(): Promise<Uint8Array> {
  const data = new TextEncoder().encode(sessionConfig.secret)
  const hash = await globalThis.crypto.subtle.digest('SHA-256', data)
  return new Uint8Array(hash)
}

// セッショントークン生成 (JWE暗号化)
export async function createSessionToken(
  user: SessionUser
): Promise<{ token: string; exp: number }> {
  const key = await getEncryptionKey()
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + sessionConfig.maxAge

  const token = await new EncryptJWT({ user })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .encrypt(key)

  return { token, exp }
}
```

**暗号化設定の選択：**

| 選択 | 理由 |
|------|------|
| `alg: 'dir'` (Direct Encryption) | キー合意過程なしで直接暗号化。単一サーバーに適合 |
| `enc: 'A256GCM'` | AES-256-GCM。認証付き暗号化で完全性 + 機密性を同時保証 |
| SHA-256でキー導出 | ユーザー入力(`AUTH_SECRET`)を正確に256ビットに変換 |

### セッション読取 / 削除 / 更新

```typescript
import { cookies } from 'next/headers'

// セッション読取
export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(sessionConfig.cookieName)?.value
  if (!token) return null

  try {
    const key = await getEncryptionKey()
    const { payload } = await jwtDecrypt(token, key)
    return (payload as any).user
  } catch {
    return null  // 復号失敗 → セッション無効
  }
}

// セッション削除
export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(sessionConfig.cookieName)
}

// セッション更新 (有効期限延長)
export async function refreshSession(): Promise<void> {
  const user = await getSession()
  if (user) await createSession(user)
}
```

### セッションCookieオプション

```typescript
{
  httpOnly: true,       // JavaScriptからアクセス不可 (XSS防止)
  secure: true,         // HTTPS専用 (本番)
  sameSite: 'lax',      // CSRF基本防御 + SAMLリダイレクト互換
  path: '/',            // 全パスで有効
  expires: new Date(),  // 明示的な有効期限
}
```

> [!WARNING]
> **`sameSite: 'lax'`を使用する理由：** `'strict'`は外部サイト(IdP)からリダイレクトで戻る時にCookieを送らないため、SAML SSOと互換性がない。`'lax'`はtop-level navigation GETリクエストでCookieを送るため、SAML Redirect Bindingと互換性がある。

### アクセス制御 (Fail-Closed)

NAVER WORKS組織のすべての構成員がSAML認証を通過できるため、**メールホワイトリスト**で実際の管理者のみアクセスを許可する。

```typescript
export function isEmailAllowed(
  email: string,
  allowedEmails: string[]
): boolean {
  if (allowedEmails.length === 0) {
    // Fail-closed: リストが空なら全アクセス遮断
    return false
  }
  return allowedEmails.includes(email.toLowerCase())
}
```

> [!TIP]
> **Fail-closed原則：** ホワイトリストが空の場合、全員を遮断。うっかり環境変数を忘れてもセキュリティが維持される。

---

## セキュリティレイヤー設計

```mermaid
graph TB
    subgraph "Layer 1: 転送セキュリティ"
        L1A["HTTPS必須"]
        L1B["Secure Cookie"]
    end

    subgraph "Layer 2: 認証"
        L2A["SAML署名検証"]
        L2B["JWEセッション暗号化"]
        L2C["メールホワイトリスト"]
    end

    subgraph "Layer 3: セッション保護"
        L3A["httpOnly Cookie"]
        L3B["SameSite=Lax"]
        L3C["セッション有効期限 (24h)"]
    end

    subgraph "Layer 4: API保護"
        L4A["CSRF Origin検証"]
        L4B["Rate Limiting"]
        L4C["監査ログ"]
    end

    L1A --> L2A
    L2A --> L3A
    L3A --> L4A

    style L1A fill:#4A90D9,color:#fff
    style L2A fill:#7B68EE,color:#fff
    style L3A fill:#50C878,color:#fff
    style L4A fill:#FFB347,color:#000
```

### CSRF防御

SAML SSOで認証されたセッションで管理者APIを保護するためにOriginヘッダーを検証する。

```typescript
export function checkCSRFOrigin(request: NextRequest): boolean {
  const method = request.method
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true

  const origin = request.headers.get('origin')
  const expectedOrigin = new URL(request.url).origin
  return origin === expectedOrigin
}
```

### Rate Limiting

管理者APIにIPベースのリクエスト制限を適用する。

```typescript
const rateLimitMap = new Map<string, { count: number; resetTime: number }>()

export function checkRateLimit(
  ip: string,
  maxRequests = 100,
  windowMs = 60000
): boolean {
  const now = Date.now()
  const record = rateLimitMap.get(ip)

  if (!record || now > record.resetTime) {
    rateLimitMap.set(ip, { count: 1, resetTime: now + windowMs })
    return true
  }
  record.count++
  return record.count <= maxRequests
}
```

### 監査ログ

すべての管理者アクションを記録する。ノンブロッキング方式でエラーが発生しても元の作業に影響を与えない。

```typescript
interface AuditLog {
  userId: string      // セッションのメール
  action: 'CREATE' | 'UPDATE' | 'DELETE'
  entityType: string  // 'press_release', 'insight', etc.
  entityId: string
  ip: string
  userAgent: string
  timestamp: Date
}

export async function createAuditLog(log: AuditLog): Promise<void> {
  try {
    // DB保存または外部ロギングサービスに送信
    await saveToDatabase(log)
  } catch {
    // Non-blocking: ログ失敗が元の作業に影響なし
    console.error('Audit log failed', log)
  }
}
```

### 証明書管理

```text
certs/
└── saml-idp.pem    # NAVER WORKS IdP公開証明書
```

- 証明書は**ファイルシステムから読み込む方式**を使用（環境変数にPEM内容を入れると改行処理の問題）
- 証明書有効期限のモニタリング必須
- 証明書更新時にNAVER WORKS Developer Consoleから新しい証明書をダウンロード → 交換

> [!NOTE]
> 証明書をソースコードリポジトリにコミットするかはセキュリティポリシーに応じて決定する。IdP公開証明書なので機密ではないが、`.gitignore`に追加してデプロイ時に別途管理するのが一般的である。

---

## 総合チェックリスト

### NAVER WORKS Developer Console設定

- [ ] SAML App登録完了
- [ ] SP Issuer (Entity ID) 設定
- [ ] ACS URL登録 (本番 + ローカル開発用)
- [ ] IdP証明書 (.pem) ダウンロード
- [ ] SSO URL確認

### アプリケーション実装

- [ ] 環境変数設定 (6つの必須値)
- [ ] 環境変数検証関数 (`validateConfig`)
- [ ] SAML AuthnRequest生成ロジック
- [ ] ACSエンドポイント (**GET + POST両方**)
- [ ] SAML Response検証 (node-saml + **xml-crypto Fallback**)
- [ ] FallbackでStatus, Conditions, Audience検証
- [ ] JWEセッショントークン生成/検証
- [ ] **303リダイレクト** + `response.cookies.set()` パターン
- [ ] コールバックURL検証 (Open Redirect防止)
- [ ] メールホワイトリスト (**Fail-closed**)
- [ ] ログアウト + SLO (オプション)

### セキュリティ

- [ ] HTTPS適用 (本番)
- [ ] httpOnly + Secure + SameSite=Lax Cookie
- [ ] CSRF Origin検証 (管理者API)
- [ ] Rate Limiting (管理者API)
- [ ] 監査ログ
- [ ] 証明書有効期限モニタリング
- [ ] `ALLOW_DEV_AUTH_BYPASS`が本番にないことを確認

### ローカル開発環境

- [ ] 自己署名SSL証明書生成
- [ ] キーチェーン信頼登録 (macOS)
- [ ] /etc/hosts設定
- [ ] Docker nginxプロキシ構成
- [ ] `allowedDevOrigins` 設定
- [ ] NAVER WORKSにローカルACS URL登録

## 関連ドキュメント

- [NAVER WORKS IdP SAML SSO適用ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso): dev/Nodejs/naver-line-works-saml-sso
- [実装ガイド](/ja/dev/Nodejs/naver-line-works-saml-sso/implementation): dev/Nodejs/naver-line-works-saml-sso/implementation
- [トラブルシューティング & ローカル開発](/ja/dev/Nodejs/naver-line-works-saml-sso/troubleshooting): dev/Nodejs/naver-line-works-saml-sso/troubleshooting
- [NodemailerでWorksMobile SMTPメール送信設定](/ko/dev/Nodejs/nodemailer-worksmobile-smtp): dev/Nodejs/nodemailer-worksmobile-smtp
