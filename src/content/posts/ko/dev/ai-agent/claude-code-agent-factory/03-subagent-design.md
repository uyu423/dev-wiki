---
title: "에이전트 공장 03: 서브 에이전트 설계"
description: "서브 에이전트는 프롬프트 저장이 아니라 라우팅, 격리, 비용 최적화 장치다. description, 도구, 모델, 권한 설계를 다룬다."
createdAt: 2026-02-16T21:04:05.754Z
updatedAt: 2026-02-17T10:01:02.462Z
tags: []
series: { id: "claude-code-agent-factory", order: 3 }
---

> [!NOTE]
> 서브 에이전트는 “전문 프롬프트”가 아니라 **자동 위임(라우팅) + 컨텍스트 격리 + 비용 최적화**를 위한 실행 단위입니다.

> [!WARNING]
> 공식 문서(Claude Code) 기준 메모
> 
> - Subagents는 Markdown + YAML frontmatter로 정의되며 `/agents`에서 생성/관리할 수 있습니다.
> - built-in subagents로 Explore/Plan/general-purpose 등이 기본 제공됩니다.
> - Background subagents에서는 MCP tools를 사용할 수 없습니다.
> 
> 출처: https://code.claude.com/docs/en/sub-agents

## 1) 파일로 정의되는 서브 에이전트 (핵심 스키마)

`cc-system`의 `subagent-creator` 스킬은 서브 에이전트를 “Markdown + YAML frontmatter”로 정의합니다.

```markdown
---
name: subagent-name
description: When to use this subagent (include "use proactively" for auto-delegation)
tools: Tool1, Tool2, Tool3
model: sonnet
permissionMode: default
skills: skill1, skill2
---

System prompt...
```

출처: 

[subagent-creator/SKILL.md](https://github.com/greatSumini/skills/blob/172bdd43626819d140101bf2080c8efcfd9cdb83/.claude/skills/subagent-creator/SKILL.md): github.com

## 2) `description`은 ‘설명’이 아니라 ‘라우팅 규칙’이다

서브 에이전트가 자동으로 호출되길 원하면 `description`이 사실상 라우터 역할을 합니다.

- 좋은 예: “Use PROACTIVELY after writing or modifying code.”
- 나쁜 예: “Helps with code” (너무 넓어서 라우팅이 무의미)

`cc-system`의 예시:

```yaml
name: brand-logo-finder
description: Finds brand logos using Brandfetch. Use when user asks for a brand's logo
tools: WebFetch, WebSearch
model: haiku
```

출처: 

- [brand-logo-finder.md](https://github.com/greatSumini/skills/blob/172bdd43626819d140101bf2080c8efcfd9cdb83/.claude/agents/brand-logo-finder.md): github.com

## 3) 도구(tools) 제한은 “안전장치 + 컨텍스트 절약”이다

서브 에이전트가 모든 도구를 쓸 수 있으면 편하지만, 운영 관점에서는 다음이 문제입니다.

- 불필요한 탐색/실행을 유발
- 위험한 명령을 실행할 가능성 증가
- 출력이 길어져 컨텍스트 오염

추천:

- 탐색 전용: `Read, Grep, Glob, WebFetch`
- 구현 전용: `Read, Edit, Write, Bash`
- 빌드/배포 전용: `Bash` 중심 + 필요한 읽기 도구

`Monet Registry`의 `build-and-screenshot` 에이전트는 “빌드/스크린샷”이라는 좁은 역할에 맞춰 도구를 제한합니다.

```yaml
name: build-and-screenshot
tools: Bash, Read, Glob, Edit
```

출처: 

- [build-and-screenshot.md](https://github.com/monet-design/monet-registry/blob/main/.claude/agents/build-and-screenshot.md): github.com

## 4) 모델(model) 선택 = 비용 라우팅

서브 에이전트를 만드는 가장 현실적인 이유 중 하나는 비용 라우팅입니다.

- “정확도 최우선”이 필요한 작은 구간만 고성능 모델
- 반복/단순 작업은 저렴한 모델

운영 팁:

- 탐색/리스트업/정규화: 저비용 모델이 적합
- 설계/아키텍처/복잡한 디버깅: 고성능 모델을 짧게

관련: 

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook

## 5) 권한 모드(permissionMode)는 “사람-에이전트 계약”이다

권한 모드는 팀/개인 선호에 따라 달라지지만, 원칙은 단순합니다.

- 자동화가 목적이면: 반복 작업 범위에 한해 허용을 넓히고
- 위험한 작업이면: 승인 기반으로 돌립니다.

특히 “삭제/배포/결제/보안 관련”은 승인 흐름이 안전합니다.

## 6) 설계 템플릿: 서브 에이전트는 ‘입력/출력/검증’이 있어야 한다

서브 에이전트 시스템 프롬프트에 최소한 아래를 포함하세요.

- **Role**: 어떤 전문가인가
- **When invoked**: 시작 시 첫 3스텝
- **Output contract**: 결과 형식(짧은 bullet, JSON 등)
- **Quality gate**: 무엇을 확인해야 통과인지

간단 예시:

```markdown
---
name: checklist-worker
description: Executes a checklist item and updates status. Use proactively in batch runs.
tools: Read, Edit, Write, Bash
model: inherit
---

You execute exactly one checklist item.
- Read the item
- Do the work
- Update status to completed/blocked
- Return a 5-line report
```

## 7) 프로젝트 레벨 vs 사용자 레벨

- 프로젝트: `.claude/agents/` (해당 레포에서만)
- 사용자: `~/.claude/agents/` (모든 프로젝트에서)

운영 추천:

- “프로젝트 특화 규칙/도메인 지식”은 프로젝트 레벨
- “재사용 가능한 범용 역할(리뷰어/테스터/문서화)”는 사용자 레벨

## 다음

서브 에이전트를 잘 만들었다면, 이제 “스킬 레이어”로 **지식/절차를 모듈화**합니다.

- [Part 04: 스킬 레이어(스킬-크리에이터로 스스로 진화시키기)](/ko/dev/ai-agent/claude-code-agent-factory/04-skill-layer-and-meta-skills): dev/ai-agent/claude-code-agent-factory/04-skill-layer-and-meta-skills

## 관련 문서

- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems
