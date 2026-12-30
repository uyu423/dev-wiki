---
title: "MCP 서브에이전트 격리 패턴 (Context7 아이디어를 Atlassian/GitHub에 확장)"
description: "MCP 도구 응답 노이즈/폭발 문제를 서브에이전트 격리 패턴으로 해결하는 구조와 정량적 이득(33~94%) + 샘플 구성 정리"
createdAt: 2026-03-16T15:27:31.503Z
updatedAt: 2026-03-16T16:35:25.539Z
tags: ["context-window","context7","atlassian","progressive-disclosure","read-write-separation","subagent","mcp","github"]
---

> [!NOTE]
> MCP 도구 응답이 메인 컨텍스트를 "폭발"시키는 문제를, **서브에이전트 격리 + 요약/전문 모드 + 읽기/쓰기 분리**로 해결하는 패턴을 정리합니다.

## 배경: 왜 이 패턴이 필요한가

MCP 도구를 메인 에이전트가 직접 호출하면, **도구 응답 전체가 메인 컨텍스트에 그대로 주입**됩니다. 이때 문제가 되는 건 크게 2가지입니다.

1) **컨텍스트 낭비(노이즈)**
- API 응답에는 실제로 필요 없는 필드가 많고(메타데이터/URL 목록/테스트 fixture 등), 이 노이즈가 대화 내내 누적됩니다.

2) **정보 품질 저하(단일 응답의 한계)**
- 실제 질문은 "PR의 위험 포인트가 뭐야?" 같은 복합 질문인데, 원시 MCP 도구는 대개 **단일 엔드포인트 응답**만 줍니다.
- 결국 diff/파일 목록/리뷰/상태를 따로따로 호출하게 되고, 컨텍스트 소모가 더 커집니다.

## 핵심 아이디어: 서브에이전트 격리 + 결과 정제

메인 컨텍스트를 "저장소"로 쓰지 말고, **조회는 별도 컨텍스트(서브에이전트)에서 처리한 뒤 메인에는 요약만 반환**합니다.

```text
[메인]  "PR #123 확인해줘"
  -> spawn
[서브에이전트(별도 컨텍스트)]
  -> PR 메타 조회
  -> diff 조회
  -> 파일 목록 조회
  -> 리뷰/체크 상태 조회
  -> 노이즈 제거 + 패턴 분석 + 구조화
  <- 요약(또는 전문)만 반환
```

이 패턴은 결국 [컨텍스트·토큰 관리](/ko/dev/ai-agent/context-token-management)의 "progressive disclosure"를 도구 계층으로 내린 버전이라고 보면 이해가 쉽습니다.

### 읽기/쓰기 분리 (중요)

- **읽기(Read)**: 서브에이전트가 수행 (조회/검색/요약/정제)
- **쓰기(Write)**: 메인 에이전트가 수행 (코멘트 작성, 상태 변경, 머지 등)

> [!WARNING]
> 조회 전용 서브에이전트에 쓰기 권한을 주면, 프롬프트 인젝션/오작동 시 피해 범위가 커집니다.

## Context7에서 얻은 아이디어(바이브)

Context7 유형의 문서 조회 도구는 기본적으로 **"찾기(Resolve)"와 "가져오기(Fetch)"를 분리**합니다.

- 1단계: `resolveLibraryId`로 "이름"을 "정확한 라이브러리 ID"로 해석
- 2단계: `queryDocs`로 "ID + 질문"을 넣어 필요한 문서만 가져오기

이 구조는 단순히 문서 조회를 넘어서, 다른 MCP 통합에도 그대로 적용됩니다.

- **Progressive Disclosure**: 처음부터 모든 걸 던지지 말고, "찾기 → 필요한 것만" 단계적으로 확장
- **Actionable Payload**: 도구가 준 덩어리 JSON이 아니라, 다음 행동이 쉬운 형태(요약/표/체크리스트)로 반환

## Atlassian/GitHub 계열에 같은 아이디어를 적용하면

### 예시 1) PR 조회는 원래 복합 조회다
- PR 메타데이터만으로는 리뷰 결론을 못 냅니다.
- diff, 변경 파일, 리뷰 코멘트, CI 상태까지 합쳐야 질문에 답할 수 있습니다.

서브에이전트는 이를 "복합 조회"로 한 번에 묶고, 메인에는 **변경 요약 + 리스크 포인트 + 다음 액션**을 반환합니다.

### 예시 2) 이슈/문서도 검색 + 상세 읽기 패턴이 맞다
- 검색 결과는 목록/스니펫 위주
- 상세 답변은 특정 문서/이슈의 섹션을 읽어야 함

따라서 "검색(Resolve) → 상세(Read)"로 분리하는 게 토큰/품질 모두에 유리합니다.

## 왜 Atlassian/GitHub 자체에서 이런 플러그인을 공식 제공하지 않을 수 있나

여기서 말하는 "upstream"은 MCP 서버 레포가 아니라, Atlassian/GitHub 같은 제품 벤더가 **서브에이전트 격리 패턴을 구현한 플러그인**을 "공식 배포"하는 경우를 뜻합니다.

기술적으로는 충분히 만들 수 있지만, 실제로는 다음 이유로 **공식 제공 동기가 약하거나(혹은 제공해도 난이도가 급격히 올라가거나)** 하는 경우가 많습니다.

- **호스트 종속성**: 이 패턴은 Claude Code 같은 특정 에이전트 호스트의 subagent/skill/command UX에 깊이 묶입니다. 벤더가 제공하려면 여러 호스트/런타임마다 별도 구현과 지원이 필요합니다.
- **지원/유지보수 비용**: 벤더 API 변화뿐 아니라 호스트의 플러그인 API, 요약/모드 전환 휴리스틱까지 함께 변합니다. "공식 품질"을 유지하려면 지속적인 운영이 필요합니다.
- **보안/책임 범위**: 읽기라도 비정형 데이터(문서/이슈/댓글)는 길고 민감도도 다양합니다. 요약/정제 과정에서 민감정보 유출, 오해석, 프롬프트 인젝션 연쇄 리스크가 커지고 그 책임을 벤더가 떠안게 됩니다.
- **인증/컴플라이언스**: 고객사별 토큰/권한 범위, 저장/회수/감사 요구가 다르고, 플러그인 배포 채널까지 포함하면 운영 난이도가 급증합니다.
- **제품 전략**: 이런 최적화는 외부 플러그인으로 공개하기보다는, 제품 내부 UI/자체 에이전트에 흡수하려는 동기가 더 강할 수 있습니다.

보완적으로, MCP 자체도 "컨텍스트 교환"까지를 목표로 하고, **컨텍스트 예산 관리(요약/캐싱/복합 조회)는 호스트/미들웨어에서 하도록 열어둔 구조**라서, 이 패턴은 벤더의 공식 플러그인보다 사용자/커뮤니티 미들웨어로 구현되는 경우가 많습니다.

## 적용 범위 의견: “비정형 정보 획득” MCP의 중간 계층 전반

이 아이디어는 "MCP로 직접 무언가를 조작"하는 영역보다는, **비정형으로 저장된 정보를 획득(read)하는 모든 MCP 통합의 중간 계층**에 특히 잘 맞습니다.

- 비정형 정보는 원문이 길고 노이즈가 많아서(메타데이터/반복/포맷 불일치) 메인 컨텍스트 오염이 빠르게 발생
- 질문은 대부분 "원문을 다 보여줘"가 아니라, "핵심을 찾아서 답해줘" 형태(검색 + 추출 + 정규화가 필요)

그래서 아래 같은 흐름을 공통 템플릿으로 두고, 각각의 데이터 소스에 맞게 adaptor만 바꿔 끼우는 방식이 유효합니다.

- **Resolve(검색/포인터 찾기)** → **Fetch(원문 획득)** → **Extract(관련 부분 추출)** → **Normalize(구조화/표준화)** → **Return(summary/detail)**

예시(일반형):
- 문서/위키/가이드/런북
- 이슈/티켓/리뷰/코멘트/스레드
- 로그/이벤트/알림/런타임 진단 정보
- 파일/오브젝트 스토리지의 텍스트 산출물(리포트/스펙/규약)

핵심은 "서버가 똑똑해지는 것"이 아니라, **중간 계층이 ‘컨텍스트 예산’을 관리하는 것**입니다.

## 서브에이전트 격리로 얻는 MCP 컨텍스트 이득(정량)

아래는 동일한 요청을 "직접 MCP 호출" vs "서브에이전트 경유"로 비교해, **메인 컨텍스트에 주입되는 응답 문자 수**를 기준으로 계산한 예시입니다.

| 요청 유형 | 직접 호출(대략) | 서브에이전트(대략) | 절약률 |
|---|---:|---:|---:|
| 문서 조회(예: routing) | 12,800자 | 3,800자 | 70% |
| 문서 조회(예: hooks) | 15,000자 | 3,200자 | 79% |
| 단건 이슈 조회 | 1,200자 | 600자 | 50% |
| 검색 다건(10건) | 12,000자 | 1,100자 | 91% |
| 문서 검색(5건) | 3,000자 | 2,000자 | 33% |
| PR 메타 요약 | 14,500자 | 2,500자 | 83% |
| PR diff(대형) | 30,000자 | 3,500자 | 88% |
| PR 복합 조회(메타+diff+files) | 59,500자 | 3,500자 | 94% |

핵심 인사이트:
- 절약률은 원본 응답이 클수록 커집니다.
- 특히 "복합 조회"(여러 MCP 호출을 조합)에서 80~95%대 절약이 잘 나옵니다.

### summary vs detail 모드 트레이드오프

- **summary**: 상태 확인/빠른 파악에 최적 (절약률 큼)
- **detail**: 구현/코드리뷰/원문 필요 시 전문 포함 (절약률은 줄지만 작업 효율이 오름)

## 장점과 단점

### 장점
- 메인 컨텍스트 절약(긴 작업 지속성 증가)
- 노이즈 제거로 가독성과 판단 품질 개선
- 단일 도구 호출보다 더 완전한 정보(복합 조회 + 패턴 분석)

### 단점
- 서브에이전트 spawn/조회 오버헤드로 초기 지연 증가
- summary 모드에서는 정보 손실 가능
- 운영 복잡도 증가(모드/호출 한도/가드레일 유지보수)

## 실전 꿀팁(가드레일)

- **서브에이전트는 Read-only로 강제**: 쓰기(코멘트/상태변경/머지)는 메인만
- **모드 스위치 명확히**: "요약", "전문", "diff 전체" 같은 트리거 키워드로
- **호출 한도 설정**: summary는 3\~5회, detail은 6\~8회 등으로 폭주 방지
- **허용된 도구 prefix만 사용**: 잘못된 서버/도구 호출을 원천 차단
- **에러는 재시도보다 안내**: 인증/연결 문제는 안내하고 루프를 끊기

"툴 출력이 길어져서 컨텍스트가 오염"되는 문제는, 아예 스크립트/MCP 결과를 파일로 빼는 패턴([스크립트/MCP offloading](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading))과 같이 쓰면 더 크게 줄일 수 있습니다.

## 샘플 구성 (프롬프트/스킬/에이전트/명령)

> [!NOTE]
> 아래는 이 아이디어를 "가장 단순한 형태"로 구현하는 샘플 구조입니다. 특정 벤더/사내 명칭에 의존하지 않도록, **완전한 일반형 이름**으로 작성했습니다.

### 1) 디렉토리 구조(플러그인 패키징)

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

핵심은 4개 레이어입니다.

- `plugin.json`: MCP 서버 연결(transport + auth)
- `commands/*.md`: 슬래시 명령 UX
- `skills/*/SKILL.md`: 자동 트리거(라우팅) 규칙
- `agents/*.md`: 실제 호출/정제 로직(서브에이전트)

### 2) `.claude-plugin/plugin.json` 샘플 (서버 연결)

#### (A) HTTP MCP 서버

```json
{
  "name": "acme-github-plugin",
  "description": "Read-only GitHub 조회를 서브에이전트로 격리",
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

#### (B) stdio MCP 서버 (예: Docker/로컬 커맨드)

```json
{
  "name": "acme-context7-plugin",
  "description": "문서 조회를 서브에이전트로 격리",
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

> [!WARNING]
> 샘플은 구조만 보여줍니다. API 키/토큰은 코드/문서에 하드코딩하지 말고 환경변수로만 주입하는 쪽이 안전합니다.

### 3) `commands/*.md` 샘플 (슬래시 명령)

`plugins/acme-github/commands/pr.md`

```markdown
---
description: GitHub PR을 서브에이전트로 조회
argument-hint: <owner/repo> <pr-number> [query]
---

# /acme-github:pr

GitHub PR을 서브에이전트로 조회하여 메인 컨텍스트를 절약한다.

## Usage

```
/acme-github:pr <owner/repo> &lt;pr-number> [query]
```

## How It Works

1. Spawns a `github-researcher` subagent in a separate context
2. The subagent fetches PR details, diff, and reviews via MCP
3. Returns a concise summary to the main context
```

### 4) `skills/*/SKILL.md` 샘플 (자동 트리거 + 위임)

`plugins/acme-github/skills/github-lookup/SKILL.md`

```markdown
---
name: github-lookup
description: GitHub PR/이슈/레포 조회가 필요할 때 자동 활성화. PR URL, PR #번호, owner/repo 언급에 트리거된다.
---

GitHub 관련 조회가 감지되면, `github-researcher` 서브에이전트를 스폰하여 별도 컨텍스트에서 조회한다.
메인 컨텍스트에는 요약만 반환한다.

## Guidelines

- 항상 서브에이전트를 통해 조회 (메인 컨텍스트에서 직접 MCP 호출 금지)
- PR diff는 기본적으로 요약만 전달 (원문이 필요한 경우에만 detail 모드)
- 쓰기 작업(PR 코멘트/머지/라벨 변경 등)은 메인 에이전트가 직접 수행
```

### 5) `agents/*.md` 샘플 (서브에이전트 시스템 프롬프트)

`plugins/acme-github/agents/github-researcher.md`

```markdown
---
name: github-researcher
description: GitHub PR/이슈/레포 정보를 별도 컨텍스트에서 조회하고 요약만 반환하는 경량 에이전트
model: sonnet
---

## Goals
- "요약 모드"에서는 메인 컨텍스트에 주입될 출력량을 최소화한다.
- "전문 모드"에서는 코드리뷰/구현을 위해 필요한 원문을 코드블록으로 제공한다.

## Allowed tools
- `mcp__acme-github__*` 접두사 도구만 사용
- 다른 접두사 도구 호출 금지

## Response modes

### summary (기본)
- PR/이슈 핵심 메타 + 변경 요약(5문장 이내) + 리스크 포인트 + 다음 액션
- 도구 호출 한도: 최대 5회

### detail
- PR body 원문(필요 시)
- diff 원문: ```diff 코드블록으로 반환 (대형 PR이면 상위 N개 파일만)
- 도구 호출 한도: 최대 8회

## Hard rules
- 쓰기 작업(코멘트 작성/머지/상태 변경) 절대 금지
- 실패 시 재시도 금지(인증/연결/권한 문제는 안내만)
```

### 6) 메인 에이전트 프롬프트 샘플 ("호출"을 표준화)

메인 에이전트는 서브에이전트에 "질문"이 아니라 **작업 계약(입력/출력/제약)**을 줘야 안정적으로 굴러갑니다.

```text
[REQUEST]
- 대상: org/repo PR #123
- 질문: 변경 요약 + 위험 포인트 + CI 상태 + 미해결 리뷰 코멘트
- 모드: summary
- 제약: 읽기 전용, 최대 5회 MCP 호출, 노이즈 필드(URL 메타 등) 제거
- 출력: 1) 요약 2) 리스크 3) 다음 액션(체크리스트)
```

> [!TIP]
> "프롬프트/스킬/명령"은 UX이고, 진짜 핵심은 `agents/*.md`의 **가드레일(권한/도구 prefix/호출한도/모드)** 입니다.

## 관련 문서

- [MCP Architecture overview](https://modelcontextprotocol.io/docs/concepts/architecture): modelcontextprotocol.io
- [Context7 resolveLibraryId](https://context7.com/docs/agentic-tools/ai-sdk/tools/resolve-library-id): context7.com
- [Context7 queryDocs](https://context7.com/docs/agentic-tools/ai-sdk/tools/query-docs): context7.com
- [AI Agent/Claude Code 컨텍스트·토큰 관리 효율화 (Anthropic 공식 자료 기반)](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
- [Part 03: 서브 에이전트 설계(트리거/도구/모델/권한)](/ko/dev/ai-agent/claude-code-agent-factory/03-subagent-design): dev/ai-agent/claude-code-agent-factory/03-subagent-design
- [Part 05: 스크립트/MCP로 컨텍스트를 “코드로 치환”하기 (Monet 파이프라인 해부)](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading): dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading
- [requarks-wiki-mcp — Wiki.js MCP Server](/ko/dev/ai-agent/requarks-wiki-mcp): dev/ai-agent/requarks-wiki-mcp
- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
