---
title: "Nodemailer로 WorksMobile SMTP 메일 보내기"
description: "네이버 WorksMobile SMTP는 외부 앱 비밀번호가 필요하다. 587, 465 포트 설정과 TypeScript 예제, 인증 실패 대처를 담았다."
createdAt: 2026-02-15T16:58:49.233Z
updatedAt: 2026-02-17T10:14:36.296Z
tags: []
---

Node.js 애플리케이션에서 [Nodemailer](https://nodemailer.com/)를 사용하여 네이버 WorksMobile(구 라인웍스) SMTP 서버를 통해 이메일을 발송하는 방법을 정리합니다.

> [!NOTE]
> WorksMobile은 기업용 협업 메신저 및 메일 서비스로, SMTP/IMAP을 통한 외부 앱 연동을 지원합니다.

## WorksMobile SMTP 설정 정보

### 서버 정보

| 항목 | 값 |
|------|-----|
| SMTP 서버명 | `smtp.worksmobile.com` |
| SMTP 포트 | `587` (STARTTLS/TLS) 또는 `465` (SSL) |
| 보안 연결 | STARTTLS/TLS 권장, SSL 대체 가능 |
| 인증 | 필수 (외부 앱 비밀번호 사용) |

### IMAP 정보 (참고)

| 항목 | 값 |
|------|-----|
| IMAP 서버명 | `imap.worksmobile.com` |
| IMAP 포트 | `993` (SSL) |

## 외부 앱 비밀번호 생성

WorksMobile SMTP를 사용하려면 일반 계정 비밀번호가 아닌 **외부 앱 전용 비밀번호**를 생성해야 합니다.

### 생성 절차

1. [WorksMobile 메일 설정](https://mail.worksmobile.com/settings)에 로그인
2. **메일 > 고급 설정 > IMAP/SMTP 설정** 메뉴 진입
3. 하단의 **메일 프로그램 환경 설정 정보** 섹션 확인
4. **외부 앱 비밀번호 생성하기** 버튼 클릭
5. 생성된 비밀번호를 안전하게 보관 (재확인 불가)

> [!WARNING]
> 외부 앱 비밀번호는 생성 시 한 번만 표시되므로, 반드시 안전한 곳에 보관하세요.

## Nodemailer 설정

### 설치

```bash
npm install nodemailer
# 또는
pnpm add nodemailer
yarn add nodemailer
```

### TypeScript 타입 정의 (선택사항)

```bash
npm install -D @types/nodemailer
```

### 기본 설정 (포트 587, STARTTLS)

```javascript
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: 'smtp.worksmobile.com',
  port: 587,
  secure: false, // STARTTLS 사용
  auth: {
    user: 'your-email@company.com',
    pass: 'your-external-app-password', // 외부 앱 비밀번호
  },
});
```

### SSL 사용 설정 (포트 465)

STARTTLS가 지원되지 않는 환경에서는 SSL을 사용할 수 있습니다.

```javascript
const transporter = nodemailer.createTransport({
  host: 'smtp.worksmobile.com',
  port: 465,
  secure: true, // SSL 사용
  auth: {
    user: 'your-email@company.com',
    pass: 'your-external-app-password',
  },
});
```

### TypeScript 예제

```typescript
import nodemailer from 'nodemailer';

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
}

const transporter = nodemailer.createTransport({
  host: 'smtp.worksmobile.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

async function sendEmail(options: EmailOptions): Promise<void> {
  await transporter.sendMail({
    from: process.env.SMTP_USER,
    to: options.to,
    subject: options.subject,
    html: options.html,
  });
}
```

## 환경 변수 관리

민감한 SMTP 자격 증명은 환경 변수로 관리하는 것이 안전합니다.

### `.env` 파일

```bash
SMTP_USER=your-email@company.com
SMTP_PASS=your-external-app-password
SMTP_FROM=your-email@company.com
```

### 사용 예제

```javascript
require('dotenv').config();

const transporter = nodemailer.createTransport({
  host: 'smtp.worksmobile.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});
```

## 이메일 발송 예제

### 기본 텍스트 메일

```javascript
const mailOptions = {
  from: 'sender@company.com',
  to: 'recipient@example.com',
  subject: '테스트 메일',
  text: '안녕하세요, 이것은 테스트 메일입니다.',
};

transporter.sendMail(mailOptions, (error, info) => {
  if (error) {
    console.error('이메일 발송 실패:', error);
  } else {
    console.log('이메일 발송 성공:', info.messageId);
  }
});
```

### HTML 메일

```javascript
const mailOptions = {
  from: 'sender@company.com',
  to: 'recipient@example.com',
  subject: 'HTML 테스트 메일',
  html: `
    <h1>안녕하세요</h1>
    <p>이것은 <strong>HTML 형식</strong>의 테스트 메일입니다.</p>
  `,
};

await transporter.sendMail(mailOptions);
```

### 여러 수신자 및 참조/숨은참조

```javascript
const mailOptions = {
  from: 'sender@company.com',
  to: 'recipient1@example.com, recipient2@example.com',
  cc: 'cc@example.com',
  bcc: 'bcc@example.com',
  replyTo: 'reply@company.com',
  subject: '다중 수신자 메일',
  text: '여러 명에게 발송되는 메일입니다.',
};

await transporter.sendMail(mailOptions);
```

## Next.js Server Actions 예제

Next.js 환경에서 Server Actions를 사용하여 이메일을 발송하는 예제입니다.

```typescript
// src/lib/email.ts
"use server";

import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: 'smtp.worksmobile.com',
  port: 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export async function sendContactEmail(formData: {
  name: string;
  email: string;
  message: string;
}) {
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to: process.env.SMTP_TO,
      replyTo: formData.email,
      subject: `${formData.name}님의 문의`,
      html: `
        <p><strong>이름:</strong> ${formData.name}</p>
        <p><strong>이메일:</strong> ${formData.email}</p>
        <p><strong>내용:</strong></p>
        <p>${formData.message}</p>
      `,
    });
    
    return { success: true };
  } catch (error) {
    console.error('이메일 발송 실패:', error);
    return { success: false, error: '이메일 발송 중 오류가 발생했습니다.' };
  }
}
```

## 트러블슈팅

### 인증 실패 (Authentication failed)

- **원인**: 일반 계정 비밀번호 사용
- **해결**: 외부 앱 비밀번호 생성 후 사용

### 연결 타임아웃

- **원인**: 방화벽에서 포트 587 또는 465 차단
- **해결**: 아웃바운드 포트 허용 설정 확인

### SSL/TLS 오류

- **원인**: `secure` 옵션과 포트 불일치
- **해결**:
  - 포트 587 → `secure: false` (STARTTLS)
  - 포트 465 → `secure: true` (SSL)

### 이메일 발송은 성공하지만 받지 못함

- **원인**: SPF/DKIM 설정 미흡, 스팸 필터
- **해결**: WorksMobile 관리자 페이지에서 SPF 레코드 확인

## 관련 문서

- [NAVER WORKS IdP SAML SSO 적용 가이드](/ko/dev/Nodejs/naver-line-works-saml-sso): dev/Nodejs/naver-works-saml-sso\
NAVER WORKS IdP 모드를 활용한 SAML 2.0 SSO 연동 Best Practice
