---
title: "AI Agent/Claude Code 컨텍스트·토큰 관리 효율화 (Anthropic 공식 자료 기반)"
description: "Anthropic 공식 자료 기반으로 Claude Code와 Claude API(에이전트)에서 컨텍스트/토큰을 효율적으로 관리하는 실전 전략 정리"
createdAt: 2026-02-17T09:43:30.606Z
updatedAt: 2026-02-17T10:15:28.341Z
tags: ["ai-agent","context-window","compaction","prompt-caching","token","context-engineering","claude-code"]
---

> [!NOTE]
> AI Agent(Claude API)와 Claude Code를 오래/깊게 쓰다 보면, "컨텍스트는 누적되고 성능/비용은 악화"됩니다. 이 문서는 Anthropic의 공식 문서를 기반으로, 컨텍스트/토큰을 실전에서 관리하는 방법을 한 곳에 정리합니다.

## 목표와 범위

- **Claude Code 사용자 관점**: `CLAUDE.md`, `/clear`, Subagents, 비용/권한/설정으로 "세션 컨텍스트"를 통제
- **Agent 개발자(API) 관점**: context window, token counting, prompt caching, compaction/context editing으로 "요청 컨텍스트"를 통제

## 핵심 원칙 (한 문장 요약)

1. **컨텍스트는 자산이 아니라 예산(budget)**: 많이 넣는다고 항상 좋아지지 않는다.
2. **progressive disclosure**: 처음엔 얇게 시작하고, 필요한 순간에만 더 로드한다.
3. **고정(prefix) vs 가변(suffix)**를 분리하라: 반복되는 prefix는 캐시/메모리/규칙 파일로, 매번 바뀌는 suffix만 대화에 둔다.

## Claude Code 실전 플레이북

### 1) 메모리(영구 컨텍스트) 계층을 설계한다

Claude Code는 여러 종류의 "메모리"를 읽어 세션 시작 컨텍스트를 구성합니다.

- **프로젝트 공유 메모리**: `./CLAUDE.md` 또는 `./.claude/CLAUDE.md`
- **규칙 모듈화**: `./.claude/rules/*.md` (YAML frontmatter로 경로 조건부 적용 가능)
- **개인 전용**: `./CLAUDE.local.md` (gitignore 자동)
- **Auto memory**: `~/.claude/projects/<project>/memory/` (엔트리 `MEMORY.md`는 **첫 200줄만** 자동 로드)

실전 팁:
- 팀 공유 규칙은 `CLAUDE.md`를 "짧게" 유지하고, 상세 규칙은 `.claude/rules/`로 분리한다.
- `CLAUDE.md`에서 `@path/to/import`로 파일을 가져오되, import 체인을 과도하게 길게 만들지 않는다.

### 2) 세션 컨텍스트를 주기적으로 리셋한다

- **작업이 바뀌면 `/clear`**: 이전 작업의 로그/디버깅 맥락이 다음 작업을 오염시키는 것을 막는다.
- **긴 세션은 `/compact`(요약) 또는 checkpoint/rewind 계열 기능**으로 정리한다.

권장 운영 루틴:
- "기능 A" 완료 -> `/rename`로 세션 이름 -> `/clear` -> "기능 B" 시작

### 3) Subagent로 탐색/검증을 분리한다

Subagent는 별도의 컨텍스트 윈도우에서 동작하므로, 아래 작업을 분리하면 본 세션 컨텍스트를 덜 오염시킵니다.

- 대규모 grep/glob 결과
- 테스트/빌드 로그
- 보안/성능 리뷰(독립적인 시각 필요)

### 4) 컨텍스트를 "대화"가 아니라 "아티팩트"로 남긴다

대량 데이터를 그대로 대화로 흘리지 말고:
- 파일(`NOTES.md`, `DECISIONS.md`, `MIGRATION_PLAN.md`)로 남기고
- 필요한 부분만 `@파일`로 로드하거나
- 스크립트/MCP로 요약된 결과(짧은 출력)만 대화로 가져옵니다.

## Claude API(에이전트 개발) 실전 플레이북

### 1) Token counting으로 사전 점검한다

`POST /v1/messages/count_tokens`는 **무료**이며, 전송 전에 입력 토큰을 추정할 수 있습니다.

- "이번 턴에 넣을 문서/툴 정의가 너무 큰가?"
- "모델 라우팅(haiku/sonnet/opus)을 바꿔야 하나?"
- "이번 요청은 압축/캐싱/편집 전략이 필요한가?"

### 2) Prompt caching으로 반복 prefix를 절약한다

반복되는 컨텍스트(툴 정의, 시스템 프롬프트, 긴 문서)를 `cache_control`로 prefix 캐시로 만들 수 있습니다.

핵심 포인트:
- 캐시 prefix 순서: `tools` -> `system` -> `messages`
- 응답의 `usage`에서 `cache_creation_input_tokens`, `cache_read_input_tokens`로 히트율을 추적
- `input_tokens`는 **마지막 cache breakpoint 이후** 토큰만 의미
- 자동 캐시 검색은 **최대 20 blocks lookback**: 블록이 많아지면 중간 breakpoints를 추가

### 3) Compaction / Context editing으로 장기 워크플로우를 견딘다

- **Server-side compaction**: 컨텍스트가 임계치에 가까워지면 서버가 요약 블록을 만들어 오래된 대화를 대체
- **Context editing**: tool result / thinking blocks를 조건부로 삭제해서 컨텍스트를 비움

실전 선택 기준:
- "대화 흐름"이 중요하면 compaction
- "툴 출력이 너무 많아서"가 문제면 tool result clearing
- "extended thinking이 컨텍스트를 먹어서"가 문제면 thinking block clearing

### 4) Long context prompting(문서가 길 때) 기본기를 지킨다

- 긴 문서는 프롬프트 상단, 질문은 하단
- 여러 문서는 XML 태그로 구조화
- quote-first(인용 먼저)로 모델의 attention을 고신호 구간에 고정

## 실전 템플릿

### 템플릿 A) 최소 CLAUDE.md 스켈레톤

```markdown
# Project Context
- 목적: (한 줄)
- 핵심 제약: (예: type safety, 테스트 필수)

## Working Agreement
- 변경은 최소 단위로
- 검증: (예: lint/test/build)

## Project Map
- src/: ...
- tests/: ...

## Commands
- test: ...
- lint: ...
- build: ...
```

### 템플릿 B) API 요청에서 prefix/suffix 분리 + 캐시

```json
{
  "model": "claude-sonnet-4-5",
  "max_tokens": 1024,
  "system": [
    {"type": "text", "text": "Your stable system prompt..."},
    {"type": "text", "text": "<LONG_REFERENCE_DOC>", "cache_control": {"type": "ephemeral"}}
  ],
  "messages": [
    {"role": "user", "content": "이번 요청의 질문/작업(짧게)"}
  ]
}
```

### 템플릿 C) Tool 출력 폭주를 컨텍스트 편집으로 제어

```json
{
  "betas": ["context-management-2025-06-27"],
  "context_management": {
    "edits": [
      {"type": "clear_thinking_20251015", "keep": {"type": "thinking_turns", "value": 2}},
      {"type": "clear_tool_uses_20250919", "trigger": {"type": "input_tokens", "value": 30000}, "keep": {"type": "tool_uses", "value": 3}}
    ]
  }
}
```

## 운영 체크리스트

- **세션 시작**: 해야 할 작업 1개만 선언(범위 좁히기)
- **탐색**: 결과가 큰 작업은 subagent로 분리
- **로그/결과**: 대화에 붙이지 말고 파일/스크립트로 축약
- **작업 전환**: `/rename` 후 `/clear`
- **장기 작업(API)**: token counting -> caching -> (필요 시) compaction/editing

## 출처 (공식 문서/공식 블로그)

- [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents): anthropic.com
- [Context windows](https://docs.anthropic.com/en/docs/build-with-claude/context-windows): docs.anthropic.com
- [Token counting](https://docs.anthropic.com/en/docs/build-with-claude/token-counting): docs.anthropic.com
- [Prompt caching](https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching): docs.anthropic.com
- [Compaction](https://docs.anthropic.com/en/docs/build-with-claude/compaction): docs.anthropic.com
- [Context editing](https://docs.anthropic.com/en/docs/build-with-claude/context-editing): docs.anthropic.com
- [Long context prompting tips](https://docs.anthropic.com/en/docs/build-with-claude/prompt-engineering/long-context-tips): docs.anthropic.com
- [Using CLAUDE.md files](https://claude.com/blog/using-claude-md-files): claude.com
- [Manage Claude's memory](https://docs.anthropic.com/en/docs/claude-code/memory): docs.anthropic.com
- [Create custom subagents](https://code.claude.com/docs/en/sub-agents): code.claude.com

## 관련 문서

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
- [Yowu's Claude Code 환경 셋팅법](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
- [Claude Agent 완전 가이드](/ko/dev/ai-agent/claude-agent-guide): dev/ai-agent/claude-agent-guide
- [Part 5: 프로덕션 배포와 실전 활용](/ko/dev/ai-agent/claude-agent-guide/05-production-guide): dev/ai-agent/claude-agent-guide/05-production-guide
- [Part 04: 컨텍스트 관리의 예술](/ko/dev/ai-agent/Claude-Code-완전-가이드/04-Part4-컨텍스트-관리의-예술): notes/Claude-Code-완전-가이드/04-Part4-컨텍스트-관리의-예술
- [Part 05: 스크립트/MCP로 컨텍스트를 “코드로 치환”하기](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading): dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading
