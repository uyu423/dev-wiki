---
title: "NAVER(Line) WORKS IdP SAML SSO 적용 가이드 (Next.js)"
description: "NAVER WORKS(LINE WORKS) IdP 모드로 Next.js App Router 기반 앱에 SAML 2.0 SSO를 연동하는 실전 Best Practice 가이드"
createdAt: 2026-02-16T13:11:31.966Z
updatedAt: 2026-02-17T10:14:40.280Z
tags: []
---

> [!NOTE]
> NAVER WORKS(LINE WORKS) IdP 모드로 Next.js App Router 기반 웹 애플리케이션에 SAML 2.0 SSO를 연동하는 실전 Best Practice 가이드.

## 하위 문서

이 가이드는 분량이 많아 4개 문서로 나뉘어져 있다.

- [구현 가이드](/ko/dev/Nodejs/naver-line-works-saml-sso/implementation): dev/Nodejs/naver-line-works-saml-sso/implementation\
설정 모듈, SAML 프로토콜 처리, ACS 엔드포인트, 로그인 진입점 구현
- [트러블슈팅 & 로컬 개발](/ko/dev/Nodejs/naver-line-works-saml-sso/troubleshooting): dev/Nodejs/naver-line-works-saml-sso/troubleshooting\
NAVER WORKS 고유 이슈 대응, 로컬 HTTPS 개발 환경 구성
- [세션 관리 & 보안](/ko/dev/Nodejs/naver-line-works-saml-sso/session-security): dev/Nodejs/naver-line-works-saml-sso/session-security\
JWE 세션 관리, 보안 레이어, 체크리스트

---

## 개요

### SAML SSO란?

**SAML (Security Assertion Markup Language) 2.0**은 서로 다른 도메인 간에 인증/인가 정보를 안전하게 교환하기 위한 XML 기반 표준 프로토콜이다. SSO(Single Sign-On)를 구현하는 가장 널리 사용되는 엔터프라이즈 표준 중 하나다.

### 왜 NAVER WORKS SSO인가?

NAVER WORKS(구 LINE WORKS)는 국내 기업용 메신저 및 협업 플랫폼으로, **IdP(Identity Provider) 모드**를 지원한다. 이를 활용하면:

- 직원들이 **NAVER WORKS 계정 하나로** 사내 웹 앱에 로그인
- 별도의 회원가입/비밀번호 관리 불필요
- 퇴사자 계정 비활성화 시 **모든 연동 앱 접근이 즉시 차단**
- 조직 관리자가 Developer Console에서 **중앙 집중 관리**

### 이 문서의 범위

```
NAVER WORKS IdP ←→ Next.js App Router (SP)
                    ├── SAML 인증 플로우
                    ├── 세션 관리 (JWE)
                    └── 접근 제어
```

---

## SAML 2.0 인증 원리

### 핵심 용어

| 용어 | 설명 | 예시 |
|------|------|------|
| **IdP** (Identity Provider) | 사용자 인증을 담당하는 시스템 | NAVER WORKS |
| **SP** (Service Provider) | 인증을 위임하는 애플리케이션 | Next.js 웹앱 |
| **Assertion** | 사용자 정보를 담은 XML 문서 | NameID, SessionIndex 등 |
| **ACS** (Assertion Consumer Service) | SP에서 SAML Response를 받는 엔드포인트 | `/auth/callback` |
| **Entity ID** (Issuer) | IdP/SP 각각의 고유 식별자 | `https://your-domain.com` |
| **Binding** | SAML 메시지 전달 방식 | HTTP-POST, HTTP-Redirect |

### SP-Initiated SSO 플로우

NAVER WORKS IdP 모드에서 가장 일반적인 패턴은 **SP-Initiated SSO**다. 사용자가 SP(우리 앱)에 먼저 접근하면, SP가 IdP로 인증을 요청하는 방식이다.

```mermaid
sequenceDiagram
    participant User as 사용자
    participant SP as Next.js App (SP)
    participant IdP as NAVER WORKS (IdP)

    User->>SP: 1. 보호된 페이지 접근
    SP-->>SP: 2. 세션 확인 → 없음

    SP->>SP: 3. AuthnRequest XML 생성
    Note right of SP: Issuer, ACS URL,<br/>NameIDPolicy 포함

    SP->>IdP: 4. 302 Redirect + SAMLRequest
    Note over SP,IdP: GET /saml2/idp/{domain}<br/>?SAMLRequest={Deflate+Base64}

    IdP-->>IdP: 5. SAMLRequest 검증
    IdP->>User: 6. 로그인 페이지 표시

    User->>IdP: 7. NAVER WORKS 계정으로 로그인
    IdP-->>IdP: 8. 인증 성공 → SAML Response 생성
    Note left of IdP: 전자 서명 포함<br/>(IdP 인증서)

    IdP->>SP: 9. POST /auth/callback<br/>SAMLResponse={Base64}
    Note over IdP,SP: HTTP-POST Binding 또는<br/>HTTP-Redirect Binding

    SP-->>SP: 10. 서명 검증 + 프로필 추출
    SP-->>SP: 11. JWE 세션 토큰 생성
    SP-->>SP: 12. httpOnly 쿠키 설정

    SP->>User: 13. 303 Redirect → 원래 페이지
    User->>SP: 14. 페이지 요청 (GET + 쿠키)
    SP-->>SP: 15. 세션 확인 → 유효
    SP->>User: 16. 페이지 렌더링
```

### AuthnRequest 구조 (SP → IdP)

```xml
<saml2p:AuthnRequest
    xmlns:saml2p="urn:oasis:names:tc:SAML:2.0:protocol"
    AssertionConsumerServiceURL="https://your-domain.com/auth/callback"
    ID="{고유 ID}"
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

### SAML Response 구조 (IdP → SP)

```mermaid
graph TD
    subgraph "SAML Response"
        R["Response"] --> I["Issuer"]
        R --> SIG["Signature<br/>URI='' (전체 문서)"]
        R --> ST["Status<br/>(Success)"]
        R --> A["Assertion"]

        A --> AI["Issuer"]
        A --> SUB["Subject"]
        A --> COND["Conditions"]
        A --> AUTH["AuthnStatement"]

        SUB --> NID["NameID<br/>(사용자 이메일)"]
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
    ID="{NAVER WORKS 발행 ID}"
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
            NotOnOrAfter="{만료 시간}"
            Recipient="https://your-domain.com/auth/callback"/>
      </saml2:SubjectConfirmation>
    </saml2:Subject>
    <saml2:Conditions NotBefore="{시작}" NotOnOrAfter="{종료}">
      <saml2:AudienceRestriction>
        <saml2:Audience>https://your-domain.com</saml2:Audience>
      </saml2:AudienceRestriction>
    </saml2:Conditions>
    <saml2:AuthnStatement AuthnInstant="..." SessionIndex="{세션 ID}">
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

## NAVER WORKS IdP 특성

NAVER WORKS는 표준 SAML 2.0을 따르지만, 다른 IdP(Google Workspace, Okta, Azure AD 등)와 비교해 몇 가지 **고유한 특성**이 있다. 이를 사전에 파악하지 않으면 연동 과정에서 예상치 못한 에러를 만나게 된다.

### 일반 IdP와의 차이점

| 항목 | 일반적인 IdP (Google, Okta 등) | NAVER WORKS |
|------|-------------------------------|-------------|
| **Signature Reference URI** | `URI="#responseId"` (특정 노드) | `URI=""` (전체 문서) |
| **서명 위치** | Response 또는 Assertion 개별 | **Response 레벨만** |
| **Assertion 서명** | 개별 서명 포함 | 미포함 |
| **SignatureMethod** | SHA-256 (`rsa-sha256`) | **SHA-1 (`rsa-sha1`)** |
| **CanonicalizationMethod** | `xml-c14n-20010315` | `xml-c14n-20010315#WithComments` |
| **NameID Format** | 다양 (email, persistent 등) | `unspecified` 고정 |
| **NameID 값** | 설정에 따라 다름 | 사용자 NAVER WORKS ID (이메일) |
| **Protocol Binding** | 주로 HTTP-POST | HTTP-POST + HTTP-Redirect 모두 사용 |

> [!WARNING]
> **핵심 주의:** 빈 Signature Reference URI (`URI=""`)는 가장 큰 차별점이자 **가장 많은 문제를 일으키는 특성**이다. XML Digital Signature 스펙(RFC 3275)에서 `URI=""`는 완전히 유효하지만, 많은 SAML 라이브러리가 이를 처리하지 못한다. 자세한 내용은 [트러블슈팅](/ko/dev/Nodejs/naver-line-works-saml-sso/troubleshooting) 문서를 참고.

### Protocol Binding 분기

NAVER WORKS는 AuthnRequest의 `ProtocolBinding` 설정에 따라 응답 방식이 달라진다:

```mermaid
graph TD
    A["AuthnRequest의 ProtocolBinding"] --> B{"값 확인"}
    B -->|"HTTP-POST"| C["POST /auth/callback<br/>Body: SAMLResponse=Base64"]
    B -->|"그 외 or 미지정"| D["GET /auth/callback<br/>?SAMLResponse=Deflate+Base64"]

    style C fill:#50C878,color:#fff
    style D fill:#FFB347,color:#000
```

**ACS 엔드포인트는 반드시 GET과 POST 모두 처리해야 한다.**

---

## 기술 스택 및 의존성

### 핵심 패키지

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

| 패키지 | 역할 | 비고 |
|--------|------|------|
| `@node-saml/node-saml` | SAML 프로토콜 처리 (1차) | AuthnRequest 생성, Response 검증 |
| `xml-crypto` | XML 전자서명 검증 (Fallback) | `URI=""` 지원 |
| `@xmldom/xmldom` | XML DOM 파싱 | Fallback 경로에서 사용 |
| `jose` | JWE 토큰 생성/검증 | 세션 관리 |

### 왜 xml-crypto가 별도로 필요한가?

```mermaid
graph LR
    subgraph "의존 관계"
        A["@node-saml/node-saml"] -->|내부 의존| B["xml-crypto"]
        A -->|내부 의존| C["@xmldom/xmldom"]
    end

    subgraph "pnpm 환경"
        D["xml-crypto<br/>(직접 의존성)"]
        E["@xmldom/xmldom<br/>(직접 의존성)"]
    end

    B -.->|"pnpm은 호이스팅 안함<br/>직접 import 불가"| D
    C -.->|"pnpm은 호이스팅 안함<br/>직접 import 불가"| E

    style D fill:#FF6B6B,color:#fff
    style E fill:#FF6B6B,color:#fff
```

`node-saml`이 이미 `xml-crypto`와 `@xmldom/xmldom`에 의존하지만, **pnpm의 strict 의존성 정책** 때문에 다른 패키지의 내부 의존성을 직접 import할 수 없다. Fallback 검증 경로에서 이 패키지들을 직접 사용하므로, `dependencies`에 명시적으로 추가해야 한다.

```bash
pnpm add xml-crypto @xmldom/xmldom
```

> [!NOTE]
> npm이나 yarn을 사용하는 경우 호이스팅에 의해 별도 설치 없이 import 가능할 수 있지만, 명시적으로 추가하는 것이 안전하다.

---

## 아키텍처 설계

### 권장 파일 구조

```
src/
├── lib/auth/
│   ├── config.ts        # 환경 변수 기반 설정 (SAML, 세션, 접근 제어)
│   ├── saml.ts          # SAML 프로토콜 (AuthnRequest, Response 검증)
│   └── session.ts       # JWE 세션 관리 (생성, 읽기, 삭제, 갱신)
├── app/(auth)/
│   └── auth/
│       ├── login/page.tsx      # SSO 진입점 (Server Component)
│       ├── callback/route.ts   # ACS 엔드포인트 (GET + POST)
│       ├── logout/route.ts     # 로그아웃 + SLO
│       └── error/page.tsx      # 인증 에러 페이지
└── app/(protected)/
    └── layout.tsx              # 인증 게이트 (세션 확인)
```

### 인증 흐름 상세

```mermaid
graph TD
    A["사용자: 보호된 페이지 접근"] --> B{"세션 쿠키<br/>존재?"}

    B -->|Yes| C{"JWE 복호화<br/>성공?"}
    C -->|Yes| D{"만료 시간<br/>유효?"}
    D -->|Yes| E["페이지 렌더링"]
    C -->|No| F["세션 삭제"]
    D -->|No| F

    B -->|No| G["redirect → /auth/login"]
    F --> G

    G --> H["Login Page<br/>(Server Component)"]
    H --> I{"기존 세션?"}
    I -->|Yes| J["redirect → 원래 페이지"]
    I -->|No| K["SAML AuthnRequest 생성"]

    K --> L["redirect → NAVER WORKS IdP"]
    L --> M["사용자: NAVER WORKS 로그인"]
    M --> N["IdP → POST/GET /auth/callback"]

    N --> O{"SAML Response<br/>검증"}
    O -->|"node-saml 성공"| P["프로필 추출"]
    O -->|"URI='' 에러"| Q["xml-crypto<br/>Fallback 검증"]
    Q -->|성공| P
    Q -->|실패| R["redirect → /auth/error"]
    O -->|기타 에러| R

    P --> S["JWE 세션 토큰 생성"]
    S --> T["303 Redirect + Set-Cookie"]
    T --> E

    style E fill:#50C878,color:#fff
    style R fill:#FF6B6B,color:#fff
    style Q fill:#FFB347,color:#000
```

### 계층 분리 원칙

```mermaid
graph TB
    subgraph "Route Layer — HTTP 요청/응답"
        L1["login/page.tsx"]
        L2["callback/route.ts"]
        L3["logout/route.ts"]
        L4["layout.tsx (auth gate)"]
    end

    subgraph "Auth Library — 인증 로직"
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

Route 핸들러는 HTTP 요청/응답만 담당하고, 인증 로직은 `lib/auth/`에 위임한다. 이 분리 덕분에:

- SAML 라이브러리 교체 시 Route 핸들러 수정 불필요
- 세션 저장소 변경(쿠키 → Redis 등) 시 `session.ts`만 수정
- 단위 테스트가 용이

---

## 참고 자료

### NAVER WORKS 공식 문서

- [SSO IdP - SAML Apps 등록](https://developers.worksmobile.com/kr/docs/sso-idp-register): developers.worksmobile.com
- [SSO IdP - SAML Request](https://developers.worksmobile.com/kr/docs/sso-idp-request): developers.worksmobile.com
- [SSO IdP - SAML Response](https://developers.worksmobile.com/kr/docs/sso-idp-response): developers.worksmobile.com

### SAML 표준 스펙

- [OASIS SAML 2.0 Core Specification](http://docs.oasis-open.org/security/saml/v2.0/saml-core-2.0-os.pdf): docs.oasis-open.org
- [RFC 3275 - XML Signature Syntax and Processing](https://www.rfc-editor.org/rfc/rfc3275): rfc-editor.org
- [SAML 2.0 Bindings (HTTP-POST, HTTP-Redirect)](http://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf): docs.oasis-open.org

### 라이브러리

- [@node-saml/node-saml](https://github.com/node-saml/node-saml): github.com
- [xml-crypto](https://github.com/node-saml/xml-crypto): github.com
- [jose (JWE/JWT)](https://github.com/panva/jose): github.com

## 관련 문서

- [Nodemailer로 WorksMobile SMTP 이메일 발송 설정](/ko/dev/Nodejs/nodemailer-worksmobile-smtp): dev/Nodejs/nodemailer-worksmobile-smtp
