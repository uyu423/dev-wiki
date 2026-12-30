---
title: "Claude Code 에이전트 공장: 100개 에이전트를 동시에 굴리는 1인 개발 루틴"
description: "프롬프트 아카이빙 → 서브에이전트/스킬 → 스크립트/MCP → 체크리스트 배치 실행까지. Claude Code를 '에이전트 운영체제'로 쓰는 실전 시리즈."
createdAt: 2026-02-16T21:02:26.501Z
updatedAt: 2026-02-17T10:15:10.279Z
tags: []
---

> [!NOTE]
> 이 시리즈는 “AI 에이전트 100개를 한 번에 관리하는 1인 유니콘 개발자(커서맛피아 최수민님)” 사례(대담 요약)와, 실제 공개 레포인 [cc-system*github.com*](https://github.com/greatSumini/cc-system), [Monet Registry*github.com*](https://github.com/monet-design/monet-registry)의 구조를 기반으로 재구성한 **Claude Code 고도화 운영 문서**입니다.
> 
> 목표는 “기능을 아는 수준”이 아니라 **나만의 에이전트 레이어를 만들어 반복 작업을 공장처럼 굴리는 수준**에 도달하는 것입니다.

> [!WARNING]
> 2026-02 업데이트 메모
> 
> - Claude Code에서 커스텀 슬래시 커맨드는 Skills로 통합되었습니다. `.claude/commands/`는 계속 동작하지만 신규 구현은 `.claude/skills/`가 권장됩니다. 출처: https://code.claude.com/docs/en/skills
> - Subagents는 built-in Explore/Plan/general-purpose 등을 포함하며 `/agents`로 생성/관리할 수 있습니다. 출처: https://code.claude.com/docs/en/sub-agents
> - Agent teams는 실험적 기능이며 기본 비활성(옵트인)입니다. 출처: https://code.claude.com/docs/en/agent-teams
> - “다른 도구는 sub-agent가 없다” 같은 단정은 최신 도구들에선 성립하지 않습니다(예: Gemini CLI sub-agents). 출처: https://geminicli.com/docs/core/subagents/

## 이 문서로 얻게 되는 것

- 프롬프트를 파일로 아카이빙하고, 재사용 가능한 ‘작업 유닛’으로 승격시키는 방법
- 서브 에이전트(Subagent), 스킬(Skill), 스크립트(Script), MCP를 분리해 **컨텍스트 비용을 구조적으로 절약**하는 방법
- 체크리스트 기반으로 100개 단위 작업을 “배치 처리”하는 운영 패턴(상태 관리, 재시도, 품질 게이트)
- URL 스크래핑 → 섹션 분해 → 컴포넌트 생성 → 빌드/스크린샷까지 이어지는 **파이프라인 사고방식**

## 핵심 아이디어 (한 장 요약)

Claude Code를 “프롬프트 입력창”이 아니라 **에이전트 운영체제**로 보면 설계가 쉬워집니다.

```
[나(오퍼레이터)]
  └─ (1) 프롬프트/규칙을 파일로 축적(prompt/, docs/)
  └─ (2) 반복 작업을 스킬/에이전트/슬래시 커맨드로 승격(.claude/)
  └─ (3) 무거운 입출력은 스크립트/MCP로 오프로드(scripts/, mcp)
  └─ (4) 대량 작업은 체크리스트로 상태를 외부화(checklist.yaml)
  └─ (5) 마스터가 워커(서브 에이전트)를 병렬 호출해서 처리
```

> [!TIP]
> “100개 에이전트를 동시에 돌린다”는 말은 보통 ‘100개의 LLM 세션’이 아니라,\
> **작업을 잘게 쪼개고(분업), 병렬로 돌리고(Parallel), 결과를 외부 상태로 합치는(체크리스트/레지스트리) 운영 방식**을 의미합니다.

## 시리즈 목차

- [Part 01: 왜 Claude Code가 ‘에이전트형 개발’에 강한가?](/ko/dev/ai-agent/claude-code-agent-factory/01-why-claude-code-is-agentic): dev/ai-agent/claude-code-agent-factory/01-why-claude-code-is-agentic
- [Part 02: 프롬프트 아카이빙과 압축(결정적 재사용성)](/ko/dev/ai-agent/claude-code-agent-factory/02-prompt-archiving-and-crystalization): dev/ai-agent/claude-code-agent-factory/02-prompt-archiving-and-crystalization
- [Part 03: 서브 에이전트 설계(트리거/도구/모델/권한)](/ko/dev/ai-agent/claude-code-agent-factory/03-subagent-design): dev/ai-agent/claude-code-agent-factory/03-subagent-design
- [Part 04: 스킬 레이어(스킬-크리에이터로 스스로 진화시키기)](/ko/dev/ai-agent/claude-code-agent-factory/04-skill-layer-and-meta-skills): dev/ai-agent/claude-code-agent-factory/04-skill-layer-and-meta-skills
- [Part 05: 스크립트/MCP로 컨텍스트를 “코드로 치환”하기 (Monet 파이프라인 해부)](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading): dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading
- [Part 06: 체크리스트 배치 실행(125~200개 작업을 한 번에 굴리는 법)](/ko/dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing): dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing
- [Part 07: 오케스트레이션(마스터-워커, DAG, HANDOFF)](/ko/dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff): dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff
- [Part 08: 운영(비용/품질/가드레일/로그)](/ko/dev/ai-agent/claude-code-agent-factory/08-ops-cost-quality-guardrails): dev/ai-agent/claude-code-agent-factory/08-ops-cost-quality-guardrails

## 레퍼런스 (외부)

- [cc-system](https://github.com/greatSumini/cc-system): github.com\
.claude/agents, .claude/skills, prompt/, docs/cc/로 “나만의 Claude Code 운영 레이어”를 구성한 공개 예시
- [Monet Registry (monet-design/monet-registry)](https://github.com/monet-design/monet-registry): github.com\
URL 스크래핑 → 섹션 분해 → 컴포넌트 생성 → 레지스트리/스크린샷 자동화를 실제 코드로 가진 예시
- [Monet Guide: Two Ways to Build](https://www.monet.design/guide): monet.design\
MCP로 컴포넌트 탐색/통합을 에이전트에 연결하는 사용 흐름

## 관련 문서

- [Yowu's Claude Code 환경 셋팅법](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems
- [Agent Team 구축 완벽 가이드](/ko/dev/ai-agent/agent-team-building-guide): dev/ai-agent/agent-team-building-guide
- [Claude Code 완전 가이드](/ko/dev/ai-agent/Claude-Code-완전-가이드): dev/ai-agent/Claude-Code-완전-가이드
