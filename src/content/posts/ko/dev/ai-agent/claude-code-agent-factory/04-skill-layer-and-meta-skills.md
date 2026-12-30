---
title: "에이전트 공장 04: 스킬 레이어와 메타 스킬"
description: "스킬은 필요할 때만 로드하는 절차 모듈이다. 스킬이 스킬을 만들게 하는 방법과 서브 에이전트와의 경계, 설계 점검 항목을 다룬다."
createdAt: 2026-02-16T21:04:05.885Z
updatedAt: 2026-02-16T21:39:31.997Z
tags: []
series: { id: "claude-code-agent-factory", order: 4 }
---

> [!NOTE]
> 스킬은 에이전트를 똑똑하게 만드는 ‘내용’이 아니라, 에이전트 운영을 견고하게 만드는 **절차(Workflow) 모듈**입니다.

> [!WARNING]
> 2026-02 업데이트 메모
> 
> - Claude Code에서 커스텀 슬래시 커맨드는 Skills로 통합되었습니다. `.claude/commands/`는 계속 동작하지만, 신규 워크플로우는 `.claude/skills/<name>/SKILL.md` 형태가 권장됩니다.
> - 따라서 `slash-command-creator` 같은 명칭은 “레거시 구조를 스킬로 생성/마이그레이션하던 시기”의 흔적으로 볼 수 있습니다.
> 
> 출처: https://code.claude.com/docs/en/skills

## 1) 스킬은 “필요할 때만 로드되는 메모리”다

긴 프로젝트 규칙을 매번 대화에 붙이면:
- 토큰이 녹고
- 맥락이 오염되고
- 재사용이 어려워집니다.

스킬을 쓰면:
- 자주 쓰는 절차를 파일로 고정하고
- 필요한 순간에만 불러오게 만들 수 있습니다.

관련:

- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook

## 2) 스킬은 메타 스킬로 진화한다 (스킬이 스킬을 만든다)

대담에서 언급된 핵심 루틴 중 하나가 “스킬 크리에이터로 서브 에이전트/스킬을 계속 만든다”는 패턴입니다.

`cc-system`에는 실제로 다음과 같은 메타 스킬들이 들어 있습니다.

- `subagent-creator`
- `skill-creator`
- `slash-command-creator` (레거시: 커스텀 슬래시 커맨드는 현재 Skills로 통합)
- `hook-creator`

출처: 

- [cc-system/.claude/skills](https://github.com/greatSumini/skills/tree/172bdd43626819d140101bf2080c8efcfd9cdb83/.claude/skills): github.com

이 패턴의 이점:

- 반복 작업을 발견 → 스킬로 승격
- 스킬이 스펙(형식/검증)을 강제 → 품질 균질화
- 시간이 지날수록 “내가 자주 하는 일”이 자동화됨

## 3) ‘스킬/에이전트 정의 포맷’을 스킬로 박제하라

초보가 흔히 겪는 문제:
- 에이전트/스킬 파일 구조를 매번 까먹음
- YAML 필드 누락
- description이 애매해 라우팅 실패

`subagent-creator` 스킬은 이를 해결하기 위해 파일 포맷과 베스트 프랙티스를 문서화합니다.

핵심 포인트:

- `description`은 라우팅을 결정하므로 구체적으로
- 도구는 최소 권한으로
- 모델은 비용 라우팅으로

출처: 

- [subagent-creator/SKILL.md](https://github.com/greatSumini/skills/blob/172bdd43626819d140101bf2080c8efcfd9cdb83/.claude/skills/subagent-creator/SKILL.md): github.com

## 4) “공식 문서 아카이빙”은 스킬 생태계의 연료다

대담에서 나온 루틴:

- 공식 문서를 마크다운으로 저장
- 그 문서를 참고해서 스킬을 생성

`cc-system`도 `docs/cc/`에 Claude Code 문서를 아카이빙합니다.

출처: 

- [cc-system/docs/cc](https://github.com/greatSumini/skills/tree/107c5037d8dc02dee673b475b8cf1c78a0d92d06/docs/cc): github.com

운영 팁:

- 공식 문서/팀 규칙/프로젝트 컨벤션을 `docs/`로 고정
- 스킬은 그 문서에 대한 “사용자 인터페이스” 역할을 하게 만들기

## 5) 스킬과 서브 에이전트의 경계(권장 기준)

- 스킬: “절차/체크리스트/템플릿/검증 규칙”
- 서브 에이전트: “역할/전문가/작업 단위 실행”

예시:

- 스킬: “서브 에이전트 만들기”, “Hook 만들기”, “PR 리뷰 포맷 생성”
- 에이전트: “코드리뷰어”, “테스트 작성자”, “스크래퍼”, “빌드/배포 담당”

## 6) 스킬 설계 체크리스트

- Trigger: 언제 호출되는가(키워드/상황)
- Input: 사용자가 무엇을 제공해야 하는가
- Output: 결과물 형식(짧은 포맷 강제)
- Guardrails: 금지사항/안전장치
- References: 읽어야 할 문서 링크

## 다음

스킬/에이전트 정의가 잡히면, 다음은 컨텍스트 비용을 줄이는 “스크립트/MCP 오프로드”로 갑니다.

- [Part 05: 스크립트/MCP로 컨텍스트를 “코드로 치환”하기 (Monet 파이프라인 해부)](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading): dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading

## 관련 문서

- [requarks-wiki-mcp — Wiki.js MCP Server](/ko/dev/ai-agent/requarks-wiki-mcp): dev/ai-agent/requarks-wiki-mcp
- [Part 3: Tool 설계와 Agent Skills](/ko/dev/ai-agent/claude-agent-guide/03-tool-design-skills): dev/ai-agent/claude-agent-guide/03-tool-design-skills
