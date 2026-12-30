---
title: "Part 07: 오케스트레이션(마스터-워커, DAG, HANDOFF)"
description: "100개 에이전트를 '호출'하는 게 아니라 '조율'하는 방법. 마스터-워커 구조, 단계형 DAG, HANDOFF 문서로 컨텍스트를 넘기는 패턴."
createdAt: 2026-02-16T21:05:23.335Z
updatedAt: 2026-02-17T10:15:24.300Z
tags: []
series: { id: "claude-code-agent-factory", order: 7 }
---

> [!NOTE]
> 이 파트는 “100개 에이전트”를 실제로 가능하게 만드는 **조율(오케스트레이션)**을 다룹니다.

## 1) 기본 구조: Orchestrator-Workers

가장 현실적인 형태는 다음입니다.

- Orchestrator(메인): 목표/범위/배치/품질 게이트/상태 업데이트
- Workers(서브): 좁은 작업 단위 수행(섹션 1개, 컴포넌트 1개, 파일 1개)

Anthropic 워크플로우 패턴으로 보면 “Orchestrator-Workers + Parallelization” 조합입니다.

관련: 

- [Part 2: 5가지 워크플로우 패턴](/ko/dev/ai-agent/claude-agent-guide/02-workflow-patterns): dev/ai-agent/claude-agent-guide/02-workflow-patterns

## 2) DAG(단계형 파이프라인)로 생각하기

대량 작업은 보통 다음처럼 단계 의존성이 있습니다.

```
(1) 입력 수집/정규화
  ↓
(2) 워커 병렬 실행
  ↓
(3) 결과 통합
  ↓
(4) 검증(테스트/빌드/스키마)
  ↓
(5) 다음 배치
```

`Monet Registry`의 URL-to-Registry도 사실상 DAG입니다.

- 스크래핑(스크립트)
- 섹션 분할 검증
- 섹션 컴포넌트 생성(병렬)
- page 컴포넌트 생성
- metadata/build/screenshot(순차)

출처: 

- [URL-to-Registry Pipeline](https://github.com/monet-design/monet-registry/blob/main/docs/url-to-registry-pipeline.md): github.com

## 3) Orchestrator의 ‘일’은 대부분 “결정”과 “검증”이다

워커가 일을 잘해도, 오케스트레이터가 아래를 못 하면 시스템이 무너집니다.

- 배치 크기 결정(과부하 방지)
- 어떤 워커를 쓸지 라우팅
- 실패를 어떻게 처리할지 정책화
- 품질 게이트 통과 여부 결정
- 상태 업데이트(체크리스트/레지스트리)

## 4) HANDOFF 문서로 컨텍스트를 넘겨라

“이어서 작업”이 필요한 순간이 오면, 컨텍스트를 억지로 유지하기보다 **핵심만 남긴 HANDOFF 문서**가 효율적입니다.

핵심 구성:

- 완료된 작업
- 시도했지만 실패한 것(원인/로그 요약)
- 다음 단계(정확한 커맨드/파일)
- 위험 요소(주의할 점)

이 패턴은 이미 위키 문서에서도 소개됩니다.

- `claude-progress.txt` 같은 진행 로그
- `HANDOFF.md` 구조화

관련: 

- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems

## 5) 마스터-워커 시스템 프롬프트 템플릿(예시)

아래는 “체크리스트 배치 실행”을 마스터가 관리하는 형태의 템플릿입니다.

```markdown
당신은 오케스트레이터다.

목표:
- checklist.yaml에서 pending N개를 골라 workers로 병렬 처리
- 결과를 checklist.yaml에 반영
- 배치 종료 후 품질 게이트 실행

규칙:
- 한 워커는 체크리스트 1개 항목만 처리
- 실패는 notes에 원인을 남기고, 재시도는 최대 3회
- 품질 게이트 실패 시 다음 배치로 넘어가지 않음

출력:
- 배치 요약(처리 개수/실패 개수)
- 실패 항목 리스트(이유/다음 조치)
```

## 6) “100개 에이전트”를 만들 때 가장 흔한 실패

- 워커의 책임 범위가 너무 넓다
- 상태가 대화에만 있고 파일로 남지 않는다
- 검증이 없어서 결과가 누적될수록 품질이 무너진다
- 배치 크기가 커서 한번 실패하면 되돌리기 어렵다

## 7) Subagents vs Agent teams (언제 무엇을 쓰나)

- Subagents: 하나의 세션 안에서 컨텍스트를 분리한 워커를 돌리고, 결과만 메인으로 가져오는 방식(탐색/테스트/검증 같은 “고출력 작업” 격리에 적합). 출처: https://code.claude.com/docs/en/sub-agents
- Agent teams: 여러 Claude Code 세션을 팀으로 묶어 “지속적으로 병렬 작업”을 돌리는 방식(서로 메시지/태스크 공유). 단, **실험적 기능이며 기본 비활성(옵트인)** 입니다. 출처: https://code.claude.com/docs/en/agent-teams

## 다음

마지막은 운영: 비용/품질/가드레일/로그를 실제로 어떻게 거는지 정리합니다.

- [Part 08: 운영(비용/품질/가드레일/로그)](/ko/dev/ai-agent/claude-code-agent-factory/08-ops-cost-quality-guardrails): dev/ai-agent/claude-code-agent-factory/08-ops-cost-quality-guardrails

## 관련 문서

- [Agent Team 구축 완벽 가이드](/ko/dev/ai-agent/agent-team-building-guide): dev/ai-agent/agent-team-building-guide
- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems
- [Part 2: 5가지 워크플로우 패턴](/ko/dev/ai-agent/claude-agent-guide/02-workflow-patterns): dev/ai-agent/claude-agent-guide/02-workflow-patterns
