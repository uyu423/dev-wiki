---
title: "Part 06: 체크리스트 배치 실행(125~200개 작업을 한 번에 굴리는 법)"
description: "작업 상태를 YAML 체크리스트로 외부화하고, 배치 크기/재시도/품질 게이트로 대량 작업을 안전하게 병렬 처리하는 운영 패턴."
createdAt: 2026-02-16T21:04:50.275Z
updatedAt: 2026-02-17T10:15:22.319Z
tags: []
series: { id: "claude-code-agent-factory", order: 6 }
---

> [!NOTE]
> “125~200개를 한 번에 돌린다”는 말은 보통 ‘한 번에 200개를 다 만들라’가 아닙니다.
> 
> **체크리스트로 상태를 외부화하고, 배치로 잘라서, 실패를 통제하면서 병렬화**하는 운영 방식입니다.

## 1) 왜 체크리스트가 핵심인가

대량 작업에서 가장 큰 리스크는 “진행 상태가 대화에 묻힌다”는 점입니다.

- 어느 작업이 끝났는지
- 무엇이 실패했는지
- 다음 배치가 무엇인지

이게 대화/메모리 의존이면 컨텍스트가 커질수록 실패합니다.

체크리스트는 이 상태를 파일로 외부화합니다.

## 2) Monet Registry의 체크리스트 패턴

`Monet Registry`는 실제로 컴포넌트 구현 상태를 YAML로 관리합니다.

- `pricing-checklist.yaml`: 125개 항목을 상태로 관리
- `unsection-hero-sections-checklist.yaml`: 47개 항목을 상태로 관리

출처:
- [pricing-checklist.yaml](https://github.com/monet-design/monet-registry/blob/main/pricing-checklist.yaml): github.com
- [unsection-hero-sections-checklist.yaml](https://github.com/monet-design/monet-registry/blob/main/unsection-hero-sections-checklist.yaml): github.com

### 체크리스트 스키마(핵심)

```yaml
description: Pricing component implementation status checklist
source_directory: agent-input/pricing
total_count: 125
status_legend:
  pending: Not started
  in_progress: Currently being implemented
  completed: Implementation finished
  skipped: Decided not to implement
components:
  - filename: foo.png
    name: pricing-foo
    status: pending
    notes: ""
```

이 형태가 좋은 이유:

- **idempotent**: 실행을 중단/재시작해도 상태가 남음
- **batchable**: `pending` 중 N개만 집어서 처리 가능
- **auditable**: 무엇을 건너뛰었는지(`skipped`)가 남음

## 3) 배치 실행 알고리즘(운영용 의사코드)

```text
loop:
  items = pick N items where status == pending
  if empty: stop

  mark items as in_progress

  run workers in parallel for each item

  for each result:
    if success: mark completed
    if retryable: mark pending + append notes
    if not worth: mark skipped + reason

  run quality gate (validate/build/tests)
  if gate fails: stop and fix
```

권장 디폴트:

- 배치 크기 N: 10~20
- 재시도: 최대 3회
- “실패는 notes에 남기고 다음 배치로 넘어가지 않는다”(품질 유지)

## 4) 체크리스트 생성도 스크립트로 오프로드하라

체크리스트의 항목 수가 크면 “초기 파일 생성”도 LLM에게 맡기지 않는 편이 좋습니다.

`Monet Registry`는 체크리스트 생성 자체를 스크립트로 만들고, 성공하면 스크립트를 제거하도록 프롬프트에 명시합니다.

출처: 

- [prompt/create-check-list.md](https://github.com/monet-design/monet-registry/blob/main/prompt/create-check-list.md): github.com

> [!TIP]
> 체크리스트는 “자동화 대상의 목록”이 아니라 “자동화 시스템의 데이터베이스”로 보세요.

## 5) 체크리스트 기반 병렬 처리에서 지켜야 할 가드레일

- 작업 유닛은 작아야 한다(섹션 1개, 파일 1개)
- 상태 전이는 단방향이 좋다(pending → in_progress → completed/skipped)
- 메인 세션은 “상태 업데이트” 책임을 가져야 한다(워커가 직접 파일을 깨지 않게)
- 품질 게이트(빌드/테스트/검증)를 배치 단위로 넣어야 한다

## 다음

체크리스트로 상태가 외부화되면, 이제는 “마스터가 워커를 어떻게 조율하느냐”가 남습니다.

- [Part 07: 오케스트레이션(마스터-워커, DAG, HANDOFF)](/ko/dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff): dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff

## 관련 문서

- [Part 07: 시스템 최적화와 자동화](/ko/dev/ai-agent/Claude-Code-완전-가이드/07-Part7-시스템-최적화와-자동화): dev/ai-agent/Claude-Code-완전-가이드/07-Part7-시스템-최적화와-자동화
- [Part 4: Multi-Agent 시스템과 System Prompt](/ko/dev/ai-agent/claude-agent-guide/04-multi-agent-systems): dev/ai-agent/claude-agent-guide/04-multi-agent-systems
