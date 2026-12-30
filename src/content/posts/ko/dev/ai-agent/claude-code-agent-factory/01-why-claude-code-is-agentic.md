---
title: "에이전트 공장 01: Claude Code가 강한 이유"
description: "컨텍스트 엔지니어링, 서브 에이전트, 병렬 처리를 기능 나열이 아닌 운영 모델의 관점에서 설명한다."
createdAt: 2026-02-16T21:02:26.709Z
updatedAt: 2026-02-17T09:59:00.957Z
tags: []
series: { id: "claude-code-agent-factory", order: 1 }
---

> [!NOTE]
> 이 파트는 “왜 Claude Code가 다른 코딩 에이전트 툴 대비 에이전트형 개발에 유리한가”를 기능 나열이 아닌 **운영 모델**로 설명합니다.

> [!WARNING]
> 2026-02 업데이트 메모
> 
> - Claude Code는 built-in subagents(Explore/Plan/general-purpose 등)와 `/agents` 기반 관리 흐름을 공식 지원합니다. 출처: https://code.claude.com/docs/en/sub-agents
> - Sub-agent 개념 자체는 이제 여러 도구에 존재합니다(예: Gemini CLI sub-agents, experimental). “다른 도구엔 없다” 같은 단정 대신, **운영 모델/가드레일/확장성의 성숙도** 관점으로 비교하는 편이 정확합니다. 출처: https://geminicli.com/docs/core/subagents/

## 1) 핵심 차이는 ‘내가 호출’ vs ‘에이전트가 에이전트를 호출’

에이전트형 개발에서 중요한 차이는 “컨텍스트를 분리한 워커(서브 에이전트)를 세션 내부에서 쉽게 띄우고 조율할 수 있느냐”입니다.

Claude Code는 Subagents를 1st-class feature로 제공하고, built-in subagents(Explore/Plan/general-purpose 등)와 `/agents` 기반 생성/관리 흐름을 공식 지원합니다.

- 메인: 작업을 쪼개고, 순서를 정하고, 결과를 합침
- 서브: 좁은 책임 범위를 가진 전문가로 독립 실행

(공식 문서) https://code.claude.com/docs/en/sub-agents

> [!TIP]
> 이 모델이 가능해지면, ‘100개 에이전트’는 과장이 아니라 **업무 분해가 잘 된 파이프라인**이 됩니다.

## 2) 컨텍스트 엔지니어링 = “정보를 넣는 기술”이 아니라 “빼는 기술”

대규모 작업에서 실패의 원인은 보통 모델 능력이 아니라 컨텍스트 운영입니다.

- 로그/스크린샷/대량 JSON을 대화에 그대로 흘리면 비용과 오염이 발생
- 반대로, 중간 산출물을 파일/스크립트/MCP 결과로 남기고 **요약된 결과만** 메인 컨텍스트에 유지하면 품질이 안정됨

이 시리즈는 컨텍스트 엔지니어링을 아래처럼 다룹니다.

- “LLM이 해야 하는 것”과 “코드가 해야 하는 것”을 분리
- 상태(State)를 대화가 아니라 파일로 외부화
- 실패/재시도를 체크리스트로 관리

관련: 

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook

## 3) 서브 에이전트는 ‘전문화 + 비용 라우팅’ 장치다

서브 에이전트는 단순 분업이 아니라 다음 3가지 목적을 동시에 달성합니다.

1. **전문화**: 좁은 도메인에서 더 일관된 출력
2. **격리**: 탐색/로그가 메인 컨텍스트를 오염시키지 않음
3. **비용 라우팅**: 어려운 작업만 비싼 모델, 나머지는 저렴한 모델

예를 들어 `cc-system`은 서브 에이전트를 Markdown + YAML frontmatter로 정의합니다.

```markdown
---
name: brand-logo-finder
description: Finds brand logos using Brandfetch. Use when user asks for a brand's logo
tools: WebFetch, WebSearch
model: haiku
---

You are a brand logo finder specialist...
```

출처: 

- [brand-logo-finder.md](https://github.com/greatSumini/skills/blob/172bdd43626819d140101bf2080c8efcfd9cdb83/.claude/agents/brand-logo-finder.md): github.com

## 4) ‘파이프라인’이 있으면 LLM은 “한 번에”가 아니라 “반복 실행”으로 강해진다

대량 작업은 한 번의 거대한 프롬프트로 끝내려 할수록 실패합니다.

대신 아래처럼 설계합니다.

- 입력을 표준화한다(프롬프트 파일/스키마)
- 중간 산출물은 파일로 남긴다(스크랩 결과, 체크리스트, 레지스트리)
- 워커는 작은 단위만 담당한다(섹션 1개 구현, 메타데이터 1개 수정)
- 메인은 배치로 돌린다(20개씩, 10개 섹션까지만)

`Monet Registry`는 URL 스크래핑 파이프라인을 문서/스크립트로 고정해 두어 이 패턴을 잘 보여줍니다.

- URL → 스크래핑: `pnpm scrape:url --url "https://example.com"`
- 섹션 분할: `sections.json`
- 섹션 컴포넌트 생성: `create-registry-component.py`
- 빌드/스크린샷: `@agent build-and-screenshot`

출처: 

- [URL-to-Registry Pipeline](https://github.com/monet-design/monet-registry/blob/main/docs/url-to-registry-pipeline.md): github.com

## 5) 이 파트의 결론: “에이전트형 개발”은 구조가 전부다

- 기능: 서브 에이전트/스킬/MCP/훅은 모두 **구조를 만들기 위한 도구**
- 목표: 내 프로젝트에서 반복되는 일을 “작업 유닛”으로 만들어 재사용
- 결과: 컨텍스트 비용이 줄고, 품질이 안정되고, 병렬화가 쉬워짐

다음: 

- [Part 02: 프롬프트 아카이빙과 압축(결정적 재사용성)](/ko/dev/ai-agent/claude-code-agent-factory/02-prompt-archiving-and-crystalization): dev/ai-agent/claude-code-agent-factory/02-prompt-archiving-and-crystalization

## 관련 문서

- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems
- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
- [Claude Code 완전 가이드](/ko/dev/ai-agent/Claude-Code-완전-가이드): dev/ai-agent/Claude-Code-완전-가이드
