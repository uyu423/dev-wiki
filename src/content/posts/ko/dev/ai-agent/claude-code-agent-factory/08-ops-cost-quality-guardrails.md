---
title: "에이전트 공장 08: 비용과 품질 가드레일"
description: "대규모 에이전트 운영은 가드레일 싸움이다. 모델 선택, 컨텍스트 정리, 최소 권한, Hook, 검증 커맨드로 시스템을 안정화한다."
createdAt: 2026-02-16T21:05:54.947Z
updatedAt: 2026-02-17T10:01:02.447Z
tags: []
series: { id: "claude-code-agent-factory", order: 8 }
---

> [!NOTE]
> “에이전트형 개발”의 승부처는 구현력이 아니라 **운영 안정성**입니다.
> 
> 많이 돌릴수록, 비용과 품질의 편차를 줄이는 가드레일이 필요합니다.

## 1) 비용(토큰)은 ‘모델 선택’이 아니라 ‘운영 습관’에서 줄어든다

- 기본 모델을 고정(Sonnet 등)
- 난제 구간만 고성능 모델을 짧게
- 작업이 끝나면 컨텍스트를 정리(`/clear`, `/compact` 등)
- 큰 데이터는 스크립트/MCP로 오프로드

관련: 

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook

## 2) 품질은 “검증 커맨드”를 파이프라인에 묶어야 유지된다

대량 작업은 사람의 눈으로 다 못 봅니다.

그래서 배치 단위로 품질 게이트를 자동화합니다.

- typecheck
- build
- tests
- metadata validate

`Monet Registry`의 `build-and-screenshot` 에이전트는 실제로 메타데이터 검증/빌드 → 프로젝트 빌드 → 서버 기동 → 스크린샷 캡처를 순서대로 수행하도록 규정합니다.

출처: 

- [build-and-screenshot.md](https://github.com/monet-design/monet-registry/blob/main/.claude/agents/build-and-screenshot.md): github.com

## 3) 가드레일 1: 도구 최소 권한 + 권한 모드

- “워커는 필요한 도구만”
- “위험한 작업은 승인 기반”

이 원칙만 지켜도 사고가 크게 줄어듭니다.

## 4) 가드레일 2: Hook으로 위험 행동을 차단/기록

Hook은 “개발자 습관을 강제하는 자동화”입니다.

예시:

- PreToolUse에서 특정 명령 차단
- PostToolUse에서 편집/실행 로그 남기기
- SubagentStop에서 결과 수집/정리

(훅 자체의 자세한 내용은 기존 가이드에서 다루고 있으니 링크로 연결합니다.)

관련: 

- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents

## 5) 가드레일 3: 상태 외부화(체크리스트/레지스트리) + 재시도 정책

- 작업 상태는 대화에 두지 말고 파일로 둔다
- 실패는 notes로 기록하고 재시도 횟수를 제한한다
- 품질 게이트가 실패하면 다음 배치로 넘어가지 않는다

관련: 

- [Part 06: 체크리스트 배치 실행](/ko/dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing): dev/ai-agent/claude-code-agent-factory/06-checklist-batch-processing

## 6) 운영 체크리스트(실전)

- 세션 시작: 기본 모델 확인
- 작업 시작: 대상/범위를 1~2문장으로 축소
- 대량 작업: 체크리스트 생성(스크립트), 배치 크기 설정(10~20)
- 배치 종료: 검증 커맨드 실행(typecheck/build/tests)
- 장기 작업: HANDOFF 문서로 상태 전달

관련: 

- [Part 07: 오케스트레이션(마스터-워커, DAG, HANDOFF)](/ko/dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff): dev/ai-agent/claude-code-agent-factory/07-orchestration-master-worker-handoff

## 7) 다음 단계(추천)

- 이 시리즈의 구조를 그대로 가져와서, 본인 프로젝트에 아래 4개부터 만들어 보세요.

1. `prompt/` 폴더와 “자주 쓰는 프롬프트 5개” 아카이빙
2. `.claude/agents/`에 역할 3개(리뷰어/테스터/배포담당)
3. `checklist.yaml` 기반 배치 실행 루틴 1개
4. 품질 게이트를 담당하는 `build-and-verify` 에이전트 1개

## 관련 문서

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Part 07: 시스템 최적화와 자동화](/ko/dev/ai-agent/Claude-Code-완전-가이드/07-Part7-시스템-최적화와-자동화): dev/ai-agent/Claude-Code-완전-가이드/07-Part7-시스템-최적화와-자동화
