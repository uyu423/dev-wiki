---
title: "에이전트 공장 02: 프롬프트 아카이빙과 압축"
description: "프롬프트를 대화가 아닌 파일로 쌓고 범용화하고 압축해서 서브 에이전트나 스킬로 승격시키는 루틴을 정리했다."
createdAt: 2026-02-16T21:02:26.925Z
updatedAt: 2026-02-17T10:01:01.962Z
tags: []
series: { id: "claude-code-agent-factory", order: 2 }
---

> [!NOTE]
> 이 파트는 “프롬프트를 잘 쓰는 법”이 아니라 **프롬프트를 자산으로 쌓는 법**을 다룹니다.
> 
> 서브 에이전트/스킬 시스템의 출발점은 대개 “프롬프트 아카이빙 습관”입니다.

> [!WARNING]
> 2026-02 업데이트 메모
> 
> - Claude Code에서 커스텀 슬래시 커맨드는 Skills로 통합되었습니다. `.claude/commands/`는 계속 동작하지만 신규 구현은 `.claude/skills/`가 권장됩니다. 출처: https://code.claude.com/docs/en/skills

## 1) 프롬프트는 ‘대화’가 아니라 ‘파일’로 남겨야 자산이 된다

대화창에만 남은 프롬프트는:
- 다시 찾기 어렵고
- 조금만 바뀌어도 재작성해야 하고
- 팀/미래의 나에게 전달이 안 됩니다.

추천 구조(예시):

```text
prompt/
  feature-x.md
  bugfix-y.md
  design-pipeline.md
  crystalize-prompt.md
```

`cc-system`도 `prompt/` 디렉토리에 파이프라인 설계 템플릿과 압축 템플릿을 별도로 둡니다.

- `prompt/design-pipeline.md`: “마스터-서브 에이전트” 중심 파이프라인 설계 지침
- `prompt/crystalize-prompt.md`: 프롬프트 압축(고해상도 토큰화) 템플릿

출처:

- [design-pipeline.md](https://github.com/greatSumini/skills/blob/107c5037d8dc02dee673b475b8cf1c78a0d92d06/prompt/design-pipeline.md): github.com
- [crystalize-prompt.md](https://github.com/greatSumini/skills/blob/107c5037d8dc02dee673b475b8cf1c78a0d92d06/prompt/crystalize-prompt.md): github.com

## 2) 아카이빙된 프롬프트를 ‘범용 프롬프트’로 승격시키는 규칙

아카이빙만 하면 재사용성이 낮습니다. “내가 매번 바꾸는 부분”을 변수화해야 합니다.

- 고정: 목적/품질 기준/금지사항/출력 포맷
- 변수: 입력(대상 파일, URL, 서비스명, 도메인 규칙, 배치 크기)

예시(간단 템플릿):

```markdown
## 목적
{GOAL}

## 입력
- 대상: {TARGET}
- 범위: {SCOPE}

## 출력
- 결과물: {DELIVERABLES}
- 형식: {FORMAT}

## 품질 게이트
- {CHECKS}
```

## 3) 프롬프트를 ‘압축(crystalize)’해야 운영 비용이 내려간다

대량 작업은 프롬프트가 길어질수록 비용이 기하급수로 증가합니다.

`crystalize-prompt.md`가 제안하는 핵심은:

- WHY는 남기고 HOW의 장황한 설명을 **고해상도 토큰(개념어/프레임워크)**으로 치환
- 반복되는 지침을 하나로 합치고 조건부로 전개

압축 지시(원문 템플릿 요약):

- 의도 보존
- 고해상도 토큰화
- 암묵적 지식 레버리지
- 조건부 전개
- 중복 제거

> [!WARNING]
> 압축은 “짧게 쓰기”가 아니라 “운영 가능한 스펙을 유지하면서 토큰을 줄이기”입니다.

## 4) 프롬프트 파일 → 서브 에이전트/스킬로 승격하는 트리거

다음 조건 중 1개라도 만족하면 “승격” 타이밍입니다.

- 3번 이상 같은 프롬프트를 다시 쓴다
- 프롬프트가 30줄을 넘어가고 규칙이 늘어난다
- 결과 품질이 들쭉날쭉해서 **검증 체크리스트**가 필요하다
- 다른 사람(또는 미래의 나)에게 넘겨야 한다

승격 방향:

- **서브 에이전트**: “특정 역할/작업”을 자동 위임하고 싶을 때
- **스킬**: “지식/절차/템플릿”을 필요할 때 로드하고 싶을 때
- **(구) 슬래시 커맨드**: Claude Code에서는 커스텀 슬래시 커맨드가 Skills로 통합되었습니다. `.claude/commands/`는 호환 유지되지만, 신규는 `.claude/skills/<name>/SKILL.md`를 권장합니다. 출처: https://code.claude.com/docs/en/skills

## 5) Monet의 prompt/ 디렉토리에서 배우는 ‘프롬프트 = 파이프라인 스펙’

`Monet Registry`는 `prompt/url-to-page.md`처럼 프롬프트 파일이 실제 파이프라인 스펙 역할을 합니다.

- 스크래핑 스크립트를 먼저 실행
- Framer 여부 확인
- 섹션 분할 검증
- 섹션별 컴포넌트를 병렬로 생성
- 마지막에 page 컴포넌트 + registry build

출처: 

- [prompt/url-to-page.md](https://github.com/monet-design/monet-registry/blob/main/prompt/url-to-page.md): github.com

핵심은 “LLM이 해야 할 일”과 “스크립트가 해야 할 일”을 분리하는 문장들입니다.

예: 스크래핑은 스크립트로 실행

```bash
npx tsx scripts/scrape/scrape-website.ts --url "{URL}"
```

## 다음

- 프롬프트가 자산이 되면, 다음은 ‘서브 에이전트 정의(트리거/도구/모델)’로 넘어갑니다.
- 다음 문서: [Part 03: 서브 에이전트 설계(트리거/도구/모델/권한)*dev/ai-agent/claude-code-agent-factory/03-subagent-design*](/ko/dev/ai-agent/claude-code-agent-factory/03-subagent-design)

## 관련 문서

- [Part 06: 고급 기능 - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Claude Code 토큰 효율화 실전 플레이북](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
