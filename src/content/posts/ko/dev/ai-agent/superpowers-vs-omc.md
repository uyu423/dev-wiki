---
title: "Superpowers vs Oh My ClaudeCode(OMC) — Claude Code 플러그인 비교 보고서"
description: "Claude Code 플러그인 Superpowers(obra)와 Oh My ClaudeCode(OMC, Yeachan-Heo)의 철학/방향/장단점/상황별 선택 전략 비교 보고서"
createdAt: 2026-02-13T06:39:46.332Z
updatedAt: 2026-02-19T10:56:42.666Z
tags: []
---

> [!NOTE]
> Claude Code 플러그인인 [Superpowers*github.com/obra/superpowers*](https://github.com/obra/superpowers) 와 [Oh My ClaudeCode(OMC)*github.com/Yeachan-Heo/oh-my-claudecode*](https://github.com/Yeachan-Heo/oh-my-claudecode) 를 철학/방향/장단점/상황별 선택 관점에서 비교 정리한 문서.
>
> 빠르게 변하는 프로젝트 특성상, 본 문서는 2026-02-19 기준 최신 공개 자료를 바탕으로 작성했으며, 도입 전 "최신성 체크" 섹션을 따라 다시 확인하는 것을 권장.
>
> 주의: 이 문서는 공개 자료 기반 비교이며, 특정 조직/레포/코드베이스의 내부 정보는 포함하지 않는다.

## 1. 한 줄 결론

- **Superpowers**: "에이전트가 일을 *바로 시작하지 못하게*" 만드는 **개발 방법론(설계-계획-TDD-리뷰-브랜치 마무리) 강제 프레임워크**
- **OMC**: "에이전트를 *여럿으로*" 만들어 **병렬 실행/역할 분리/검증 루프/관측(HUD, 비용, 상태)** 을 자동화하는 **오케스트레이션 레이어**

둘 다 강력하지만, 최적화 목표가 다르다:

- **규율/검증/과잉구현 방지**가 1순위면 Superpowers
- **처리량(throughput)/병렬화/운영 자동화**가 1순위면 OMC

## 2. 프로젝트 개요(스냅샷)

| | Superpowers | Oh My ClaudeCode(OMC) |
|---|---|---|
| GitHub | https://github.com/obra/superpowers | https://github.com/Yeachan-Heo/oh-my-claudecode |
| 정체성 | agentic skills framework + 소프트웨어 개발 워크플로우 | multi-agent orchestration for Claude Code |
| 핵심 메시지 | "process over guessing" / TDD / evidence | "Don't learn Claude Code. Just use OMC." / Team-first |
| 주요 메커니즘 | skills(워크플로우 강제) + worktree + TDD + code review | modes(autopilot/team/ralph/ulw/eco...) + routing + hooks/HUD + verify/fix loops |
| 설치(Claude Code) | `/plugin marketplace add obra/superpowers-marketplace` 후 `/plugin install ...` | `/plugin marketplace add https://github.com/Yeachan-Heo/oh-my-claudecode` 후 `/plugin install oh-my-claudecode` |

## 3. 철학/방향성 비교

### 3.1. Superpowers: "개발 방법론을 에이전트에 강제"

Superpowers는 코딩 에이전트가 구현부터 뛰어드는 것을 막고, **설계-계획-실행-검증**의 프로세스를 강제한다.

- 설계를 질문으로 끌어내고, 사용자가 읽을 수 있는 크기로 나눠 제시하고 승인 받음
- 승인 후 구현 계획을 2-5분 단위 태스크로 쪼개고, 각 태스크는 파일 경로/검증 절차를 포함
- 구현 단계에서 **RED/GREEN TDD**를 강하게 강조(테스트 먼저)
- 태스크 사이에 코드리뷰/브랜치 마무리(merge/PR/cleanup)까지 워크플로우에 포함

근거:
- README의 "Basic Workflow"와 "Philosophy" 섹션
  - https://github.com/obra/superpowers
- RELEASE-NOTES의 "HARD-GATE", EnterPlanMode 인터셉트 등(설계 단계 스킵 방지 강화)
  - https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md

### 3.2. OMC: "오케스트레이션으로 처리량을 끌어올린다"

OMC는 사용자가 자연어로 목표를 말하면, 작업을 성격에 따라 쪼개고 **전문화된 에이전트로 위임/병렬화/검증**한다.

- Team 모드: `team-plan -> team-prd -> team-exec -> team-verify -> team-fix(loop)` 형태의 단계적 파이프라인(공식 권장)
- autopilot/ultrawork/ralph/ecomode 등 다양한 실행 모드
- HUD/statusline, 상태 파일, 훅 시스템, 비용/토큰 분석 등 "운영" 기능이 풍부
- 선택적으로 Codex/Gemini를 CLI/MCP로 연결해 교차검증/디자인 리뷰에 활용 가능

근거:
- README의 Team 모드 및 모드 소개
  - https://github.com/Yeachan-Heo/oh-my-claudecode
- 아키텍처 문서(스킬/에이전트/훅/검증 프로토콜)
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/ARCHITECTURE.md
- 레퍼런스(모드/스킬/훅/도구 목록)
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md
- 문서 사이트(Team/Autopilot/Ralph/Ultrawork 개요)
  - https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html

## 4. 무엇이 "강제"되고, 무엇이 "자동"인가

| 항목 | Superpowers | OMC |
|---|---|---|
| 설계 단계 강제 | 강함(설계 승인 전 구현 금지 방향으로 강화) | 선택적(플랜/PRD 파이프라인 및 라우팅으로 유도) |
| TDD 강제 | 강함(RED/GREEN/REFACTOR를 중심에 둠) | 가능하지만 기본 방향은 오케스트레이션/검증(필요 시 tdd 성향 스킬/지시로 강화) |
| 병렬화 | 있음(병렬 에이전트 디스패치 스킬) | 매우 강함(ultrawork/Team/ultrapilot 등) |
| 관측/운영 | 비교적 단순(워크플로우 중심) | 매우 풍부(HUD/상태/비용/훅/세션 메모리) |
| "완주" 지향 | 프로세스 준수로 완주율을 끌어올림 | ralph/verify/fix 루프 등 "완주"가 기능으로 존재 |

## 5. 강점/약점(실전 관점)

### 5.1. Superpowers

장점
- 에이전트의 흔한 실패(바로 구현, 과잉 구현, 테스트 생략)를 **프로세스로 억제**
- git worktree/리뷰/브랜치 마무리까지 포함된 "개발 루프" 지향

약점/리스크
- 작은 변경에도 설계/계획 게이트가 체감상 오버헤드가 될 수 있음
- 팀이 TDD/프로세스 문화가 약하면 마찰이 커질 수 있음
- Claude Code의 **Agent Teams(TeamCreate/TaskList/SendMessage)** 와의 네이티브 통합이 아직 없다는 논의가 있음
  - https://github.com/obra/superpowers/issues/469
- subagent 실행 시 Superpowers의 핵심 컨텍스트(예: using-superpowers 확장 내용)가 **서브 에이전트에게 전파되지 않는** 버그가 보고됨
  - https://github.com/obra/superpowers/issues/237
- Windows에서 SessionStart hook이 CLI를 멈추게 하거나(입력 불가), 경로 치환이 깨지는 등 **플랫폼/업스트림 의존** 이슈가 반복적으로 보고됨
  - https://github.com/obra/superpowers/issues/419
  - https://github.com/obra/superpowers/issues/420
  - https://github.com/anthropics/claude-code/issues/23279
- subagent를 많이 생성하는 방식에서 권한/승인 프롬프트가 잦아져 자율 실행 경험이 끊길 수 있음
  - https://github.com/obra/superpowers/issues/150

### 5.2. OMC

장점
- 큰 작업을 빠르게 쪼개 **전문화 + 병렬 실행 + 검증 루프**로 처리량을 끌어올리기 좋음
- HUD/훅/상태/비용 분석 등 운영 기능이 강해 "에이전트 운영"이 쉬움

약점/리스크
- Team 모드는 Claude Code 네이티브 Teams가 필요하며, `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` 같은 **실험적 플래그에 의존**한다.
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md
- 업데이트 후 `/omc:omc-setup` 재실행을 권장하는 구조라, 기존 설정(특히 글로벌 설정)을 어떻게 보존/분리할지 운영 루틴이 필요하다.
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md
  - https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html
- 릴리스 속도가 매우 빠르고, 실제로 Breaking Changes가 등장한다(버전 고정/업데이트 절차가 중요).
  - https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0
- 선택적 멀티 모델(Codex/Gemini) 연동은 강력하지만, 조직 환경에서는 비용/정책/설치 난이도를 고려해야 한다.
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md

### 5.3. 선택을 어렵게 만드는 “현실 리스크” 체크리스트

> [!WARNING]
> 아래 항목은 특정 코드베이스와 무관하게, 플러그인 선택 시 자주 실패하는 포인트다.

- **OS/셸 호환성**: 훅이 `.sh` 기반인지, Windows/PowerShell에서 문제가 있는지
- **멀티 에이전트 표면**: Claude Code 네이티브 Teams를 쓰는지, subagent를 순차로 도는지
- **컨텍스트 전파**: 메인 세션에서만 강제되는 규율이 “서브 에이전트에도 동일하게 적용”되는지
- **업데이트 루틴**: 업데이트 후 재셋업이 필요한지, 설정 덮어쓰기 위험이 있는지
- **검증 기본값**: TDD/리뷰가 기본값인지, 선택 옵션인지

## 6. 상황별 선택 가이드

| 상황 | 더 유리한 선택 | 이유 |
|---|---|---|
| 에이전트가 설계를 스킵/과잉 구현을 자주 한다 | Superpowers | HARD-GATE/체크리스트/워크플로우 강제 성격이 맞음 |
| 테스트가 중요한 코드(인증/결제/보안)에서 안전하게 굴리고 싶다 | Superpowers | TDD + 증거 기반 검증을 중심 철학으로 둠 |
| 여러 모듈/레이어를 동시에 손대는 큰 작업이 많다 | OMC | 전문 에이전트 분업 + 강한 병렬화가 실질 이득 |
| 상태/비용/진행을 관측하며 운영하고 싶다 | OMC | HUD/analytics/상태 관리/훅 시스템 |
| 팀 단위로 "에이전트 조직"을 꾸려 쓰고 싶다 | OMC | Team 파이프라인이 공식 권장 표면 |

## 7. 도입/운영 팁

### 7.1. 동시에 둘 다 쓰는 것(충돌 가능성)

둘 다 "세션 시작 시 컨텍스트 주입 + 자동 트리거"가 강한 플러그인이라, **동시에 설치/활성화하면 규칙/라우팅 충돌** 가능성이 높다.

권장 전략
- 프로젝트 단위로 하나를 선택해서 적용(프로젝트 단위 설정이 글로벌 설정보다 안전)
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md

### 7.2. 2시간 파일럿 체크리스트

- 작은 기능 추가(2-3파일)
  - Superpowers: 설계/계획 게이트가 과한지
  - OMC: 자동 위임/병렬화가 오버헤드가 아닌지
- 중간 리팩토링(10+파일)
  - Superpowers: 태스크 분해/리뷰 루프가 생산적인지
  - OMC: 병렬화 + verify/fix 루프가 실질 이득인지

### 7.3. 운영 리스크 최소화 팁

- **버전 고정**: 빠른 릴리스 프로젝트는 업데이트를 “한 번에” 따라가지 말고, 파일럿 → 고정 → 점진 업데이트가 안전하다.
- **설정 범위 분리**: 글로벌 설정을 바꾸는 셋업/업데이트가 있다면, 프로젝트 단위 설정으로 영향 범위를 좁힌다.
- **Teams 의존성 확인**: TeamCreate 기반 워크플로를 쓸 계획이면, 실험 플래그/권한/환경(특히 CI/Windows)을 먼저 검증한다.

## 8. 최신성 체크(도입 전 필수)

- Superpowers
  - README: https://github.com/obra/superpowers
  - RELEASE-NOTES: https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md
  - 주요 이슈(선택 기준에 직접 영향):
    - subagent 컨텍스트 전파: https://github.com/obra/superpowers/issues/237
    - Agent Teams 통합 논의: https://github.com/obra/superpowers/issues/469
    - Windows hooks: https://github.com/obra/superpowers/issues/419
- OMC
  - README: https://github.com/Yeachan-Heo/oh-my-claudecode
  - CHANGELOG: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/CHANGELOG.md
  - REFERENCE: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md
  - Breaking Changes(예: v4.0.0): https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0

## 참고 자료

- [Superpowers](https://github.com/obra/superpowers): github.com/obra/superpowers
- [Superpowers Release Notes](https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md): raw.githubusercontent.com
- [Superpowers: How I'm using coding agents in Oct 2025](https://blog.fsck.com/2025/10/09/superpowers/): blog.fsck.com
- [Superpowers issue #237 — subagent context gap](https://github.com/obra/superpowers/issues/237): github.com
- [Superpowers issue #469 — Agent Teams integration discussion](https://github.com/obra/superpowers/issues/469): github.com
- [Superpowers issue #419 — Windows SessionStart freeze](https://github.com/obra/superpowers/issues/419): github.com
- [Superpowers issue #150 — subagent permission prompts](https://github.com/obra/superpowers/issues/150): github.com
- [Oh My ClaudeCode](https://github.com/Yeachan-Heo/oh-my-claudecode): github.com/Yeachan-Heo/oh-my-claudecode
- [OMC Documentation](https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html): yeachan-heo.github.io
- [OMC Architecture](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/ARCHITECTURE.md): raw.githubusercontent.com
- [OMC Reference](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md): raw.githubusercontent.com
- [OMC Changelog](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/CHANGELOG.md): raw.githubusercontent.com
- [OMC v4.0.0 Release Notes (Breaking Changes)](https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0): github.com

## 관련 문서

- [Claude Code Native Team vs OMC Team/Swarm — 아키텍처 심층 비교](/ko/dev/ai-agent/claude-code-native-team-vs-omc-team): dev/ai-agent/claude-code-native-team-vs-omc-team
- [Oh My ClaudeCode(OMC) 기능 총정리 레퍼런스](/ko/dev/ai-agent/oh-my-claudecode-reference): dev/ai-agent/oh-my-claudecode-reference
- [Oh My ClaudeCode(OMC) 온라인 활용기·팁 총정리](/ko/dev/ai-agent/oh-my-claudecode-online-tips): dev/ai-agent/oh-my-claudecode-online-tips
- [Yowu's Claude Code 환경 셋팅법](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
- [AI Agent/Claude Code 컨텍스트·토큰 관리 효율화](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
- [Oh My OpenCode vs Oh My ClaudeCode — 종합 비교 분석](/ko/dev/ai-agent/omo-vs-omc): dev/ai-agent/omo-vs-omc
- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): notes/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Part 05: Git과 GitHub 워크플로우 완전 정복](/ko/dev/ai-agent/Claude-Code-완전-가이드/05-Part5-Git과-GitHub-워크플로우-완전정복): notes/Claude-Code-완전-가이드/05-Part5-Git과-GitHub-워크플로우-완전정복
