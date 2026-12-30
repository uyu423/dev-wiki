---
title: "NAVER WORKS SAML SSO 세션 관리와 보안"
description: "이메일 같은 민감 정보가 담기는 세션을 왜 JWT가 아닌 JWE로 만드는지, CSRF 방어와 감사 로그, 점검 체크리스트를 다룬다."
createdAt: 2026-02-16T13:15:34.263Z
updatedAt: 2026-02-16T14:27:31.772Z
tags: []
---

> [!NOTE]
> [NAVER WORKS IdP SAML SSO 적용 가이드](/ko/dev/Nodejs/naver-line-works-saml-sso)의 하위 문서. JWE 기반 세션 관리와 보안 레이어 설계를 다룬다.

---

## 세션 관리

### JWE vs JWT — 왜 JWE인가?

```mermaid
graph LR
    subgraph "JWT - Signed Only"
        A["Header.Payload.Signature"]
        A1["무결성 보장"]
        A2["내용 노출"]
    end

    subgraph "JWE - Encrypted"
        B["Header.Key.IV.Ciphertext.Tag"]
        B1["무결성 보장"]
        B2["내용 비공개"]
    end

    style A2 fill:#FF6B6B,color:#fff
    style B2 fill:#50C878,color:#fff
```

| 비교 | JWT (JWS) | JWE |
|------|-----------|-----|
| 토큰 내용 | Base64 디코딩으로 누구나 읽기 가능 | 암호화되어 키 없이 읽기 불가 |
| 적합한 경우 | 공개 가능한 정보 (예: 공개 프로필) | 민감한 정보 (이메일, 세션 데이터) |
| 세션 토큰 용도 | 이메일, NameID가 노출됨 | **이메일, NameID가 보호됨** |

SAML SSO 세션에는 사용자 이메일, NameID 등 민감 정보가 포함되므로 **JWE(암호화)**가 적합하다.

### 세션 토큰 구현

```typescript
import { EncryptJWT, jwtDecrypt } from 'jose'

interface SessionUser {
  email: string
  nameID: string
  sessionIndex?: string
  attributes?: Record<string, string>
}

// SHA-256으로 256-bit 암호화 키 유도
async function getEncryptionKey(): Promise<Uint8Array> {
  const data = new TextEncoder().encode(sessionConfig.secret)
  const hash = await globalThis.crypto.subtle.digest('SHA-256', data)
  return new Uint8Array(hash)
}

// 세션 토큰 생성 (JWE 암호화)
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

**암호화 설정 선택:**

| 선택 | 이유 |
|------|------|
| `alg: 'dir'` (Direct Encryption) | 키 합의 과정 없이 직접 암호화. 단일 서버에 적합 |
| `enc: 'A256GCM'` | AES-256-GCM. 인증된 암호화로 무결성 + 기밀성 동시 보장 |
| SHA-256으로 키 유도 | 사용자 입력(`AUTH_SECRET`)을 정확히 256비트로 변환 |

### 세션 읽기 / 삭제 / 갱신

```typescript
import { cookies } from 'next/headers'

// 세션 읽기
export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(sessionConfig.cookieName)?.value
  if (!token) return null

  try {
    const key = await getEncryptionKey()
    const { payload } = await jwtDecrypt(token, key)
    return (payload as any).user
  } catch {
    return null  // 복호화 실패 → 세션 무효
  }
}

// 세션 삭제
export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(sessionConfig.cookieName)
}

// 세션 갱신 (만료 시간 연장)
export async function refreshSession(): Promise<void> {
  const user = await getSession()
  if (user) await createSession(user)
}
```

### 세션 쿠키 옵션

```typescript
{
  httpOnly: true,       // JavaScript에서 접근 불가 (XSS 방지)
  secure: true,         // HTTPS 전용 (프로덕션)
  sameSite: 'lax',      // CSRF 기본 방어 + SAML 리다이렉트 호환
  path: '/',            // 전체 경로에서 유효
  expires: new Date(),  // 명시적 만료 시간
}
```

> [!WARNING]
> **`sameSite: 'lax'`를 사용하는 이유:** `'strict'`는 외부 사이트(IdP)에서 리다이렉트로 돌아올 때 쿠키를 보내지 않아 SAML SSO와 호환되지 않는다. `'lax'`는 top-level navigation GET 요청에서 쿠키를 보내므로 SAML Redirect Binding과 호환된다.

### 접근 제어 (Fail-Closed)

NAVER WORKS 조직의 모든 구성원이 SAML 인증을 통과할 수 있으므로, **이메일 화이트리스트**로 실제 관리자만 접근을 허용한다.

```typescript
export function isEmailAllowed(
  email: string,
  allowedEmails: string[]
): boolean {
  if (allowedEmails.length === 0) {
    // Fail-closed: 목록이 비어있으면 모든 접근 차단
    return false
  }
  return allowedEmails.includes(email.toLowerCase())
}
```

> [!TIP]
> **Fail-closed 원칙:** 화이트리스트가 비어있으면 전원 차단. 실수로 환경 변수를 빠뜨려도 보안이 유지된다.

---

## 보안 레이어 설계

```mermaid
graph TB
    subgraph "Layer 1: 전송 보안"
        L1A["HTTPS 필수"]
        L1B["Secure Cookie"]
    end

    subgraph "Layer 2: 인증"
        L2A["SAML 서명 검증"]
        L2B["JWE 세션 암호화"]
        L2C["이메일 화이트리스트"]
    end

    subgraph "Layer 3: 세션 보호"
        L3A["httpOnly Cookie"]
        L3B["SameSite=Lax"]
        L3C["세션 만료 (24h)"]
    end

    subgraph "Layer 4: API 보호"
        L4A["CSRF Origin 검증"]
        L4B["Rate Limiting"]
        L4C["감사 로그"]
    end

    L1A --> L2A
    L2A --> L3A
    L3A --> L4A

    style L1A fill:#4A90D9,color:#fff
    style L2A fill:#7B68EE,color:#fff
    style L3A fill:#50C878,color:#fff
    style L4A fill:#FFB347,color:#000
```

### CSRF 방어

SAML SSO로 인증된 세션에서 관리자 API를 보호하기 위해 Origin 헤더를 검증한다.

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

관리자 API에 IP 기반 요청 제한을 적용한다.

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

### 감사 로그

모든 관리자 액션을 기록한다. 비차단(non-blocking) 방식으로 에러가 발생해도 원래 작업에 영향을 주지 않는다.

```typescript
interface AuditLog {
  userId: string      // 세션의 이메일
  action: 'CREATE' | 'UPDATE' | 'DELETE'
  entityType: string  // 'press_release', 'insight', etc.
  entityId: string
  ip: string
  userAgent: string
  timestamp: Date
}

export async function createAuditLog(log: AuditLog): Promise<void> {
  try {
    // DB 저장 또는 외부 로깅 서비스로 전송
    await saveToDatabase(log)
  } catch {
    // Non-blocking: 로그 실패가 원래 작업에 영향 없음
    console.error('Audit log failed', log)
  }
}
```

### 인증서 관리

```text
certs/
└── saml-idp.pem    # NAVER WORKS IdP 공개 인증서
```

- 인증서는 **파일 시스템에서 읽어오는 방식** 사용 (환경 변수에 PEM 내용을 넣으면 줄바꿈 처리 문제)
- 인증서 만료일 모니터링 필수
- 인증서 갱신 시 NAVER WORKS Developer Console에서 새 인증서 다운로드 → 교체

> [!NOTE]
> 인증서를 소스 코드 저장소에 커밋할지는 보안 정책에 따라 결정한다. IdP 공개 인증서이므로 민감하지 않지만, `.gitignore`에 추가하고 배포 시 별도 관리하는 것이 일반적이다.

---

## 종합 체크리스트

### NAVER WORKS Developer Console 설정

- [ ] SAML App 등록 완료
- [ ] SP Issuer (Entity ID) 설정
- [ ] ACS URL 등록 (프로덕션 + 로컬 개발용)
- [ ] IdP 인증서 (.pem) 다운로드
- [ ] SSO URL 확인

### 애플리케이션 구현

- [ ] 환경 변수 설정 (6개 필수값)
- [ ] 환경 변수 검증 함수 (`validateConfig`)
- [ ] SAML AuthnRequest 생성 로직
- [ ] ACS 엔드포인트 (**GET + POST 모두**)
- [ ] SAML Response 검증 (node-saml + **xml-crypto Fallback**)
- [ ] Fallback에서 Status, Conditions, Audience 검증
- [ ] JWE 세션 토큰 생성/검증
- [ ] **303 리다이렉트** + `response.cookies.set()` 패턴
- [ ] 콜백 URL 검증 (Open Redirect 방지)
- [ ] 이메일 화이트리스트 (**Fail-closed**)
- [ ] 로그아웃 + SLO (선택)

### 보안

- [ ] HTTPS 적용 (프로덕션)
- [ ] httpOnly + Secure + SameSite=Lax 쿠키
- [ ] CSRF Origin 검증 (관리자 API)
- [ ] Rate Limiting (관리자 API)
- [ ] 감사 로그
- [ ] 인증서 만료일 모니터링
- [ ] `ALLOW_DEV_AUTH_BYPASS`가 프로덕션에 없는지 확인

### 로컬 개발 환경

- [ ] 자체 서명 SSL 인증서 생성
- [ ] 키체인 신뢰 등록 (macOS)
- [ ] /etc/hosts 설정
- [ ] Docker nginx 프록시 구성
- [ ] `allowedDevOrigins` 설정
- [ ] NAVER WORKS에 로컬 ACS URL 등록

## 관련 문서

- [NAVER WORKS IdP SAML SSO 적용 가이드](/ko/dev/Nodejs/naver-line-works-saml-sso): dev/Nodejs/naver-line-works-saml-sso
- [구현 가이드](/ko/dev/Nodejs/naver-line-works-saml-sso/implementation): dev/Nodejs/naver-line-works-saml-sso/implementation
- [트러블슈팅 & 로컬 개발](/ko/dev/Nodejs/naver-line-works-saml-sso/troubleshooting): dev/Nodejs/naver-line-works-saml-sso/troubleshooting
- [Nodemailer로 WorksMobile SMTP 이메일 발송 설정](/ko/dev/Nodejs/nodemailer-worksmobile-smtp): dev/Nodejs/nodemailer-worksmobile-smtp
