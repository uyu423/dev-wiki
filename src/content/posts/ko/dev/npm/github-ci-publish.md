---
title: "GitHub Actions를 통한 npm 패키지 자동 배포"
description: "GitHub Actions CI/CD에서 npm 패키지를 자동 publish하는 방법. Trusted Publishing(OIDC)과 Granular Access Token 두 가지 방식 비교 및 설정 가이드."
createdAt: 2026-02-12T12:40:14.284Z
updatedAt: 2026-02-17T10:13:58.311Z
tags: ["automation","npm","github-actions","ci-cd","trusted-publishing","oidc","devops"]
---

> [!NOTE]
> GitHub Actions에서 npm 패키지를 자동으로 publish하는 두 가지 방법을 정리한다.\
> **Trusted Publishing(OIDC)**이 npm 공식 권장 방식이며, 토큰 없이 배포가 가능하다.

## 인증 방식 비교

| | Trusted Publishing (OIDC) | Granular Access Token |
|---|---|---|
| **보안** | 토큰 없음, OIDC 단기 인증 | 장기 토큰 secret 관리 필요 |
| **설정 위치** | npmjs.com 패키지 Settings | npmjs.com Access Tokens + GitHub Secrets |
| **Provenance** | 자동 생성 | `--provenance` 플래그 필요 |
| **npm CLI 요구** | 11.5.1+ / Node 22.14.0+ | 9.5.0+ |
| **Runner 제한** | GitHub-hosted only (self-hosted 미지원) | 제한 없음 |
| **첫 publish** | 불가 (패키지 존재해야 설정 가능) | 가능 |
| **npm 권장** | ✅ 권장 | ⚠️ 보안 경고 표시 |

> [!WARNING]
> 2025년 11월부터 npm은 Legacy 토큰을 제거하고 Granular Access Token만 지원한다.\
> 토큰 생성 시 "Trusted Publishing을 대신 사용하라"는 보안 경고가 표시된다.

## 사전 준비: package.json 설정

npm publish에 필요한 필드를 package.json에 추가한다.

```json
{
  "name": "@your-scope/your-package",
  "version": "1.0.0",
  "main": "dist/index.js",
  "bin": {
    "your-package": "dist/index.js"
  },
  "files": [
    "dist",
    "README.md",
    "LICENSE"
  ],
  "repository": {
    "type": "git",
    "url": "git+https://github.com/owner/repo.git"
  },
  "publishConfig": {
    "access": "public"
  },
  "scripts": {
    "prepublishOnly": "npm run check && npm run build && npm test"
  }
}
```

### 필드 설명

| 필드 | 용도 |
|------|------|
| `bin` | `npx`로 실행 가능하게 만듦. entry 파일에 `#!/usr/bin/env node` shebang 필요 |
| `files` | npm 패키지에 포함할 파일/디렉토리 명시. `README*`, `LICENSE*`, `package.json`은 항상 자동 포함됨 |
| `repository` | npm 페이지에 GitHub 링크 표시. **Trusted Publishing의 provenance 검증에도 사용** (대소문자 일치 필요) |
| `publishConfig.access` | scoped 패키지(`@scope/name`)는 기본이 restricted이므로 `public` 명시 필요 |
| `prepublishOnly` | 로컬 `npm publish` 실행 시 안전장치 (type check → build → test) |

> [!NOTE]
> `files` 필드가 있어도 npm은 `README*`, `LICENSE*`, `CHANGELOG*` 패턴의 파일을 항상 포함한다.\
> 번역 README(`README.ko.md` 등)가 있으면 같이 포함되는데, `.npmignore`로도 제외할 수 없다.

---

## 방법 1: Trusted Publishing (OIDC) — 권장

### 원리

```mermaid
sequenceDiagram
    participant GH as GitHub Actions
    participant OIDC as GitHub OIDC Provider
    participant NPM as npm Registry

    GH->>OIDC: OIDC 토큰 요청 (id-token: write)
    OIDC-->>GH: 단기 OIDC 토큰 발급
    GH->>NPM: npm publish + OIDC 토큰
    NPM->>NPM: OIDC 토큰 검증 (repo, workflow 확인)
    NPM-->>GH: publish 성공 + provenance 자동 생성
```

GitHub Actions가 OIDC 토큰을 발급하고, npm이 이를 검증하여 인증한다. 장기 보관 토큰이 존재하지 않으므로 유출 위험이 없다.

### 제약사항

> [!WARNING]
> - npm CLI **11.5.1+** / Node **22.14.0+** 필요
> - **GitHub-hosted runner만** 지원 (self-hosted 미지원)
> - 패키지가 npm에 **이미 존재해야** Trusted Publisher를 설정할 수 있음
> - 따라서 **첫 번째 publish는 반드시 로컬에서 수동으로** 실행해야 함

### Step 1: 첫 publish (로컬, 1회만)

```bash
# npm 로그인
npm login

# scoped 패키지의 경우 org에 본인 계정이 owner로 등록되어 있어야 함
npm org ls <your-org>

# 첫 publish
npm publish --access public

# 2FA 활성화 시 OTP 필요
npm publish --access public --otp=123456
```

### Step 2: npmjs.com에서 Trusted Publisher 설정

1. https://www.npmjs.com/ → 패키지 페이지 → **Settings**
2. **Trusted Publisher** 섹션 → **GitHub Actions** 선택
3. 아래 정보 입력:

| 필드 | 값 | 설명 |
|------|-----|------|
| Organization or user | `owner` | GitHub username 또는 org name |
| Repository | `repo-name` | 레포지토리 이름 |
| Workflow filename | `publish.yml` | `.github/workflows/` 안의 파일명 (확장자 포함) |
| Environment name | *(비워두기)* | GitHub Environments 사용 시에만 입력 |

4. 저장

> [!CAUTION]
> npm은 설정 저장 시 값을 검증하지 않는다. 오타가 있으면 publish 시점에야 에러가 발생하므로 **대소문자까지 정확히** 입력해야 한다.

### Step 3: GitHub Actions Workflow

```yaml
name: Publish to npm

on:
  push:
    tags:
      - 'v*'

jobs:
  ci:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node-version }}
          cache: npm
      - run: npm ci
      - run: npm run check
      - run: npm run build
      - run: npm test

  publish:
    needs: ci
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write    # OIDC 토큰 발급에 필수
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          registry-url: https://registry.npmjs.org
          cache: npm
      - run: npm ci
      - run: npm run build

      - name: Verify tag matches package.json version
        run: |
          PKG_VERSION="v$(node -p "require('./package.json').version")"
          GIT_TAG="${GITHUB_REF#refs/tags/}"
          if [ "$PKG_VERSION" != "$GIT_TAG" ]; then
            echo "::error::Tag $GIT_TAG does not match package.json version $PKG_VERSION"
            exit 1
          fi

      - run: npm publish --access public
        # NODE_AUTH_TOKEN 불필요! OIDC가 자동 처리
        # --provenance 플래그 불필요! 자동 생성
```

### 핵심 포인트

- `permissions.id-token: write` — **publish job에만** 설정 (top-level이 아닌 job-level 권장)
- `NODE_AUTH_TOKEN` / `NPM_TOKEN` — **불필요**. OIDC가 대체
- `--provenance` — **불필요**. Trusted Publishing 사용 시 자동 생성
- `--access public` — scoped 패키지 첫 publish 시 필요 (이후에도 명시 권장)
- `registry-url` — `actions/setup-node`에서 반드시 설정해야 npm CLI가 올바른 registry를 사용

### 배포 방법

```bash
# package.json version 업데이트 + 태그 생성 + 커밋
npm version patch   # 또는 minor, major

# push (태그 포함)
git push && git push --tags
```

`v*` 태그 push → CI 통과 → npm publish 자동 실행

---

## 방법 2: Granular Access Token

Trusted Publishing을 사용할 수 없는 경우(self-hosted runner, 첫 publish 자동화 등)에 사용한다.

### Step 1: npm Access Token 생성

1. https://www.npmjs.com/ → **Access Tokens** → **Generate New Token** → **Granular Access Token**
2. 설정:

| 설정 | 값 |
|------|-----|
| Name | `github-actions-publish` |
| Expiration | 원하는 기간 |
| Packages | 대상 패키지 선택, **Read and Write** |
| Bypass 2FA | `true` (CI에서 2FA 입력 불가) |

3. 토큰 복사

### Step 2: GitHub Secret 등록

GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
- Name: `NPM_TOKEN`
- Value: 복사한 토큰

### Step 3: GitHub Actions Workflow

```yaml
name: Publish to npm

on:
  push:
    tags:
      - 'v*'

permissions:
  contents: read
  id-token: write   # provenance 생성에 필요

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          registry-url: https://registry.npmjs.org
          cache: npm
      - run: npm ci
      - run: npm run build

      - name: Verify tag matches package.json version
        run: |
          PKG_VERSION="v$(node -p "require('./package.json').version")"
          GIT_TAG="${GITHUB_REF#refs/tags/}"
          if [ "$PKG_VERSION" != "$GIT_TAG" ]; then
            echo "::error::Tag $GIT_TAG does not match package.json version $PKG_VERSION"
            exit 1
          fi

      - run: npm publish --provenance --access public
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

### Token 방식과 Trusted Publishing의 차이

```diff
  # Trusted Publishing
  - run: npm publish --access public
+ # 토큰 불필요, provenance 자동

  # Token 방식
  - run: npm publish --provenance --access public
    env:
      NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
+ # --provenance 명시 필요, 토큰 필요
```

---

## 태그-버전 검증 패턴

두 방식 모두 tag와 package.json version 불일치를 방지하는 검증 step을 포함한다:

```yaml
- name: Verify tag matches package.json version
  run: |
    PKG_VERSION="v$(node -p "require('./package.json').version")"
    GIT_TAG="${GITHUB_REF#refs/tags/}"
    if [ "$PKG_VERSION" != "$GIT_TAG" ]; then
      echo "::error::Tag $GIT_TAG does not match package.json version $PKG_VERSION"
      exit 1
    fi
```

이렇게 하면 `npm version patch && git push --tags`로 만든 태그만 publish된다. 잘못된 태그를 push해도 실패하므로 안전하다.

---

## Trusted Publishing 전환 마이그레이션

기존 Token 방식에서 Trusted Publishing으로 전환하는 순서:

1. **Trusted Publisher 설정** (npmjs.com 패키지 Settings)
2. **Workflow 수정** (NODE_AUTH_TOKEN 제거, `--provenance` 제거)
3. **테스트 배포** (새 버전 태그 push로 확인)
4. **Token 접근 제한** (npmjs.com → 패키지 Settings → Publishing access → "Require two-factor authentication and disallow tokens")
5. **기존 토큰 폐기** (npmjs.com → Access Tokens에서 삭제)
6. **GitHub Secret 삭제** (repo Settings → Secrets에서 `NPM_TOKEN` 삭제)

> [!WARNING]
> 반드시 Trusted Publishing이 정상 동작하는 것을 확인한 후 토큰을 폐기해야 한다.

---

## Troubleshooting

### `Unable to authenticate` 에러

- Workflow filename이 npmjs.com 설정과 **정확히** 일치하는지 확인 (대소문자, `.yml` 확장자)
- `id-token: write` permission이 publish job에 설정되어 있는지 확인
- GitHub-hosted runner를 사용하고 있는지 확인 (self-hosted 미지원)

### `EOTP` 에러 (로컬 publish 시)

```bash
npm publish --access public --otp=<AUTHENTICATOR_CODE>
```

2FA가 활성화된 계정에서는 OTP 코드가 필요하다.

### 첫 publish 시 `404 Not Found`

scoped 패키지는 npm org에 본인 계정이 **owner**로 등록되어 있어야 한다:
```bash
npm org ls <your-org>   # 권한 확인
```

### Tag push 후 workflow가 실행되지 않음

- `on.push.tags` 패턴이 태그 이름과 매치하는지 확인 (예: `v*`는 `v1.0.0`에 매치)
- 태그가 올바른 브랜치에서 생성되었는지 확인

### Version conflict (이미 존재하는 버전)

npm은 같은 버전을 두 번 publish할 수 없다. `npm version patch`로 버전을 올려야 한다.

---

## References

- [npm Trusted Publishing 공식 문서](https://docs.npmjs.com/trusted-publishers)
- [npm Provenance 공식 문서](https://docs.npmjs.com/generating-provenance-statements)
- [npm Access Tokens 공식 문서](https://docs.npmjs.com/about-access-tokens)
- [GitHub Actions OIDC 문서](https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/about-security-hardening-with-openid-connect)
- [OpenSSF Trusted Publishers 명세](https://repos.openssf.org/trusted-publishers-for-all-package-repositories)
