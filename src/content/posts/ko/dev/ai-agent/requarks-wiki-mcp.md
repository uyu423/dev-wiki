---
title: "requarks-wiki-mcp — Wiki.js MCP Server"
description: "Wiki.js 인스턴스를 AI 에이전트의 지식 베이스로 활용할 수 있게 해주는 MCP 서버. 29개 도구(읽기 19 + 쓰기 10), 3개 내장 리소스, 다중 안전장치, LLM 친화적 에러 처리 포함."
createdAt: 2026-02-16T13:27:31.879Z
updatedAt: 2026-02-17T10:14:48.390Z
tags: ["ai-agent","knowledge-base","graphql","wikijs","claude-code","typescript","mcp"]
---

> [!NOTE]
> [Wiki.js](https://js.wiki/) 인스턴스를 AI 에이전트의 지식 베이스처럼 사용할 수 있게 해주는 [MCP(Model Context Protocol)](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents) 서버.\
> AI 에이전트가 위키 페이지를 검색, 조회, 생성, 수정, 삭제할 수 있도록 Wiki.js GraphQL API를 브릿지한다.

> [!WARNING]
> 이 글은 원래 필요한 사람들에게 도움을 주기 위해 [Wiki.js 공식 Discussions](https://github.com/requarks/wiki/discussions)에 게시했으나, 알 수 없는 이유로 글이 삭제되어 이곳에 다시 작성한다.

## 개요

**requarks-wiki-mcp**는 [Claude Code](/ko/dev/ai-agent/claude-code-setup-for-yowu)나 Claude Desktop 같은 MCP 클라이언트에서 Wiki.js를 지식 베이스로 활용할 수 있도록 설계된 MCP 서버다.

| 항목 | 값 |
|------|------|
| 패키지명 | `@yowu-dev/requarks-wiki-mcp` |
| 버전 | v0.3.1 |
| 라이선스 | MIT |
| Node.js | 20+ |
| 전송 방식 | stdio (stdin/stdout) |
| GitHub | [uyu423/requarks-wiki-mcp](https://github.com/uyu423/requarks-wiki-mcp) |
| npm | [@yowu-dev/requarks-wiki-mcp](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp) |

### 주요 특징

- **29개 MCP 도구**: 읽기 19개 + 쓰기 10개
- **포괄적인 Wiki.js 커버리지**: 페이지, 댓글, 태그, 에셋, 사용자, 네비게이션, 시스템 정보
- **다중 안전장치**: 쓰기 비활성화 기본값, 확인 토큰, 드라이런, 경로 제한
- **LLM 친화적 에러 처리**: 타입 기반 에러 분류 + 수정 방법 안내 포함
- **보안 강화**: 민감 필드 필터링, URL 검증, 입력 길이 제한, timing-safe 토큰 비교
- **HTTP 복원력**: 타임아웃, 지수 백오프 재시도, 요청 상관관계 ID

## 아키텍처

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

### 프로젝트 구조

```
requarks-wiki-mcp/
├── src/
│   ├── index.ts              # 부트스트랩: config → ctx → 도구 등록 → 연결
│   ├── types.ts              # 공유 타입: WikiConfig, ToolContext, ToolModule
│   ├── config.ts             # 환경변수 파싱: loadConfig() → WikiConfig
│   ├── errors.ts             # 에러 분류 체계 (WikiError 계층) + LLM 포맷팅
│   ├── graphql.ts            # GraphQL 클라이언트 팩토리 (타임아웃 + 재시도)
│   ├── safety.ts             # 쓰기 안전장치 + 경로 정규화 + 감사 로깅
│   ├── resources/            # MCP 리소스 (마크다운 가이드, Mermaid 가이드, 권한 가이드)
│   └── tools/                # 도구별 1파일 (29개)
│       ├── registry.ts       # allTools[] 내보내기 (단일 임포트)
│       ├── searchPages.ts    # wikijs_search_pages
│       ├── createPage.ts     # wikijs_create_page (mutation)
│       └── ...               # 나머지 27개 도구
├── test/                     # node:test 기반 테스트
├── dist/                     # 빌드 출력
└── package.json              # ESM, Node >=20
```

## 설치 및 설정

### 사전 조건

1. **Node.js 20+** 설치
2. **Wiki.js 인스턴스**가 접근 가능한 상태
3. **Wiki.js API 키(JWT)** 생성
   - Wiki.js 관리자 화면에서 `Administration → API`로 이동
   - API 액세스를 활성화하고 API 키를 생성

### MCP 클라이언트 설정

[Claude Code](/ko/dev/ai-agent/claude-code-setup-for-yowu)에서 사용하려면 `~/.claude.json`의 `mcpServers` 필드에 추가한다.

> [!WARNING]
> Claude Code는 `~/.claude.json` 파일에서 MCP 서버를 로드한다. `~/.claude/.mcp.json`이나 `settings.json`의 `mcpServers`는 무시된다.

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "npx",
      "args": ["-y", "@yowu-dev/requarks-wiki-mcp@latest"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_GRAPHQL_PATH": "/graphql",
        "WIKI_DEFAULT_LOCALE": "ko",
        "WIKI_DEFAULT_EDITOR": "markdown",
        "WIKI_MUTATIONS_ENABLED": "true",
        "WIKI_MUTATION_CONFIRM_TOKEN": "",
        "WIKI_MUTATION_DRY_RUN": "false",
        "WIKI_ALLOWED_MUTATION_PATH_PREFIXES": "",
        "WIKI_HTTP_TIMEOUT_MS": "15000",
        "WIKI_HTTP_MAX_RETRIES": "2"
      }
    }
  }
}
```

### 로컬 빌드로 등록하기

npm 배포 없이 로컬에서 직접 실행할 수도 있다.

```bash
git clone https://github.com/uyu423/requarks-wiki-mcp.git
cd requarks-wiki-mcp
npm install && npm run build
```

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "node",
      "args": ["/absolute/path/to/requarks-wiki-mcp/dist/index.js"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_MUTATIONS_ENABLED": "true"
      }
    }
  }
}
```

### 환경변수

| 변수 | 필수 | 기본값 | 설명 |
|------|------|--------|------|
| `WIKI_BASE_URL` | O | - | Wiki.js 기본 URL |
| `WIKI_API_TOKEN` | O | - | Wiki.js API 키 JWT |
| `WIKI_GRAPHQL_PATH` | X | `/graphql` | GraphQL 엔드포인트 경로 |
| `WIKI_DEFAULT_LOCALE` | X | `en` | 기본 locale |
| `WIKI_DEFAULT_EDITOR` | X | `markdown` | 기본 에디터 |
| `WIKI_MUTATIONS_ENABLED` | X | `false` | 쓰기 도구 활성화 여부 |
| `WIKI_MUTATION_CONFIRM_TOKEN` | X | (빈값) | 쓰기 추가 안전장치 토큰 |
| `WIKI_MUTATION_DRY_RUN` | X | `true` | 드라이런 모드 (미리보기만) |
| `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` | X | (빈값) | 쓰기 허용 경로 prefix (쉼표 구분) |
| `WIKI_HTTP_TIMEOUT_MS` | X | `15000` | HTTP 타임아웃 (ms) |
| `WIKI_HTTP_MAX_RETRIES` | X | `2` | 읽기 실패 최대 재시도 횟수 |

## 읽기 도구 (19개)

### 페이지 도구

| 도구 | 설명 |
|------|------|
| `wikijs_search_pages` | 위키 페이지 전체 텍스트 검색 |
| `wikijs_list_pages` | locale 필터 및 정렬로 페이지 목록 조회 |
| `wikijs_get_page_by_path` | 경로 + locale로 페이지 본문 조회 |
| `wikijs_get_page_by_id` | 숫자 ID로 페이지 본문 조회 |
| `wikijs_get_page_tree` | 사이트 계층 탐색 (폴더/페이지/전체) |
| `wikijs_get_page_history` | 페이지 편집 히스토리 조회 |
| `wikijs_get_page_version` | 특정 버전의 전체 본문 조회 |
| `wikijs_get_page_links` | 페이지 링크 관계 (지식 그래프) |

### 태그 도구

| 도구 | 설명 |
|------|------|
| `wikijs_list_tags` | 모든 태그 목록 조회 |
| `wikijs_search_tags` | 쿼리와 일치하는 태그 검색 |

### 댓글 도구

| 도구 | 설명 |
|------|------|
| `wikijs_list_comments` | 페이지의 모든 댓글 목록 조회 |
| `wikijs_get_comment` | ID로 단일 댓글 조회 |

### 시스템 및 기타 도구

| 도구 | 설명 |
|------|------|
| `wikijs_get_system_info` | Wiki.js 버전, DB 유형, 사용 통계 |
| `wikijs_get_navigation` | 네비게이션 트리 구조 |
| `wikijs_get_site_config` | 사이트 설정 (민감 정보 제외) |
| `wikijs_list_assets` | 에셋 목록 조회 |
| `wikijs_list_asset_folders` | 에셋 폴더 목록 조회 |
| `wikijs_get_current_user` | 현재 인증된 사용자 프로필 |
| `wikijs_search_users` | 사용자 검색 |

## 쓰기 도구 (10개)

> [!WARNING]
> 쓰기 도구는 `WIKI_MUTATIONS_ENABLED=true`일 때만 활성화된다.

### 페이지 쓰기

| 도구 | 설명 |
|------|------|
| `wikijs_create_page` | 새 페이지 생성 (본문, 태그, 메타데이터) |
| `wikijs_update_page` | 기존 페이지 수정 |
| `wikijs_delete_page` | 페이지 삭제 |
| `wikijs_move_page` | 페이지 이동/이름 변경 |
| `wikijs_restore_page` | 이전 버전으로 복원 |

### 댓글 쓰기

| 도구 | 설명 |
|------|------|
| `wikijs_create_comment` | 페이지에 댓글 생성 |
| `wikijs_update_comment` | 댓글 수정 |
| `wikijs_delete_comment` | 댓글 삭제 |

### 태그 쓰기

| 도구 | 설명 |
|------|------|
| `wikijs_update_tag` | 태그의 slug/title 수정 |
| `wikijs_delete_tag` | 모든 페이지에서 태그 삭제 |

## 쓰기 안전장치

이 MCP 서버는 의도하지 않은 쓰기를 방지하기 위해 4단계 안전장치를 제공한다.

### 1단계: 전역 비활성화 (기본값)

`WIKI_MUTATIONS_ENABLED`가 기본적으로 `false`이므로, 명시적으로 활성화하지 않으면 모든 쓰기 도구가 차단된다.

### 2단계: 확인 토큰

`WIKI_MUTATION_CONFIRM_TOKEN`을 설정하면, 모든 쓰기 호출에 일치하는 `confirm` 값이 필요하다. timing-safe 비교를 사용하여 타이밍 공격을 방지한다.

### 3단계: 경로 제한

`WIKI_ALLOWED_MUTATION_PATH_PREFIXES`로 쓰기를 허용할 경로를 제한할 수 있다. 예: `dev,tips`로 설정하면 `dev/` 및 `tips/` 하위에서만 쓰기가 가능하다.

### 4단계: 드라이런 모드

`WIKI_MUTATION_DRY_RUN=true`(기본값)이면 실제 쓰기 대신 미리보기만 반환한다.

### 감사 로깅

모든 쓰기 시도(드라이런 포함)는 구조화된 JSON으로 stderr에 기록된다. 민감 정보(API 토큰 등)는 자동으로 `[REDACTED]` 처리된다.

## 에러 처리

LLM이 에러를 이해하고 스스로 해결할 수 있도록 타입 기반 에러 분류와 수정 안내를 제공한다.

| 에러 클래스 | 코드 | 설명 |
|-------------|------|------|
| `WikiAuthError` | 401 | API 토큰 인증 실패 |
| `WikiForbiddenError` | 403 | 권한 부족 (6008~6013) |
| `WikiNotFoundError` | 404 | 페이지/댓글 없음 |
| `WikiValidationError` | 422 | 입력값 검증 실패 |
| `WikiTransientError` | 5xx | 일시적 서버 오류 |
| `WikiRateLimitedError` | 429 | 요청 제한 초과 |
| `WikiMutationDisabledError` | - | 쓰기 비활성화 상태 |
| `WikiInvalidTokenError` | - | 확인 토큰 불일치 |
| `WikiPathNotAllowedError` | - | 허용되지 않은 경로 |

### Wiki.js 주요 에러 코드

| 코드 | 의미 | 해결 방법 |
|------|------|-----------| 
| 6002 | `PageDuplicateCreate` | 이미 같은 경로에 페이지 존재 |
| 6003 | `PageNotFound` | 페이지 경로/ID 확인 |
| 6004 | `PageEmptyContent` | 본문 내용 필수 |
| 6005 | `PageIllegalPath` | 경로에 유효하지 않은 문자 포함 |
| 6013 | `PageViewForbidden` | `read:pages`/`read:source` 권한 확인 |
| 8002 | `CommentPostForbidden` | `write:comments` 권한 확인 |

## 권장 API 키 권한

### 읽기 전용 사용

- `read:pages`, `read:source`
- `read:comments`
- 의도한 경로/locale에 대한 페이지 규칙

### 읽기+쓰기 사용

- `read:pages`, `read:source`, `write:pages`
- `manage:pages` 또는 `delete:pages` (삭제/이동용)
- `read:comments`, `write:comments`, `manage:comments`
- `manage:system` (태그 관리용)

## MCP 리소스

이 서버는 3개의 내장 리소스를 제공한다. LLM이 이 리소스를 읽어 Wiki.js 마크다운 문법이나 다이어그램 작성, 권한 문제를 스스로 해결할 수 있다.

| 리소스 URI | 설명 |
|------------|------|
| `wikijs://markdown-guide` | Wiki.js 마크다운 문법 가이드 (CommonMark/GFM + 확장) |
| `wikijs://mermaid-guide` | Wiki.js 번들 Mermaid 8.8.2 다이어그램 문법 가이드 (지원 9종 다이어그램, 미지원 기능 경고, 버전 제한사항) |
| `wikijs://api-permissions-guide` | API 권한 모델, 에러 코드, 자가 진단 가이드 |

## 활용 예시: Claude Code Skill 만들기

이 MCP 서버를 더 효과적으로 활용하려면, 본인 환경에 맞는 별도의 [Claude Code Skill](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills)을 만들어서 사용하는 것을 권장한다.

Skill을 통해 위키 구조, 경로 규칙, 콘텐츠 스타일 가이드, 관련 문서 자동 연결 등을 시스템 프롬프트로 정의하면 AI 에이전트가 위키를 훨씬 더 체계적으로 관리할 수 있다.

> [!TIP]
> Skill 샘플은 [이 Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd)에서 확인할 수 있다.

### Skill 디렉토리 구조 예시

```
~/.claude/skills/wiki-knowledge-manager/
├── skill.md    # Skill 정의 (시스템 프롬프트)
└── ...
```

### Skill에 포함하면 좋은 내용

- **위키 구조 정의**: `/dev/**`, `/tips/**`, `/notes/**`, `/book/**` 등 경로별 용도
- **콘텐츠 가이드라인**: 각 경로별 권장 문서 구조와 스타일
- **관련 문서 탐색**: 태그/키워드/형제 페이지 기반 자동 탐색 전략
- **양방향 링크 관리**: 새 문서 생성 시 역방향 링크 제안
- **다국어 동기화**: 같은 문서의 다른 locale 버전 관리

## 보안 가이드

> [!CAUTION]
> API 토큰은 서버 측에만 보관하고, 클라이언트에 노출하지 않는다.

- **읽기 전용으로 시작**: `WIKI_MUTATIONS_ENABLED=false` 유지
- **드라이런 먼저**: 쓰기 활성화 전에 `WIKI_MUTATION_DRY_RUN=true`로 테스트
- **확인 토큰 설정**: 프로덕션에서는 `WIKI_MUTATION_CONFIRM_TOKEN`에 강력한 랜덤 토큰 사용
- **경로 제한**: `WIKI_ALLOWED_MUTATION_PATH_PREFIXES`로 쓰기 범위 최소화
- **민감 필드 필터링**: `wikijs_get_system_info`는 `dbHost`, `configFile` 등을 자동으로 제외
- **입력 길이 제한**: `scriptJs`/`scriptCss` 필드는 10,000자로 제한

## Wiki.js API 알려진 이슈

Wiki.js GraphQL API를 사용할 때 주의할 점:

- `pages.tree`의 mode는 GraphQL enum (`FOLDERS`, `PAGES`, `ALL`)으로 전달해야 한다
- `pages.history`는 `offsetPage`/`offsetSize`로 페이지네이션한다 (`offset`/`limit` 아님)
- 쓰기 응답의 `locale` 필드는 null을 반환하므로 응답에서 요청하면 안 된다
- `update` 시 `tags`가 undefined이면 Wiki.js가 `.map()` 에러로 충돌한다 (항상 `[]` 전달)
- `update` 시 `description`이 null이면 거부된다 (undefined 또는 문자열 사용)

## 관련 문서

- [Yowu's Claude Code 환경 셋팅법](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
- [Claude Agent 완전 가이드](/ko/dev/ai-agent/claude-agent-guide): dev/ai-agent/claude-agent-guide
- [Part 3: Tool 설계와 Agent Skills](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills): dev/ai-agent/claude-agent-guide/03-tool-design-skills
- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): notes/Claude-Code-완전-가이드/06
- [GitHub Repository](https://github.com/uyu423/requarks-wiki-mcp): github.com/uyu423
- [npm Package](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp): npmjs.com
- [Skill 샘플 Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd): gist.github.com/uyu423
