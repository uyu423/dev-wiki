---
title: "Claude Code 가이드 07: 시스템 최적화와 자동화"
description: "시스템 프롬프트 줄이기, 긴 작업의 지수 백오프, 백그라운드 실행과 headless 모드 CI/CD 연동을 다룬다."
createdAt: 2026-02-12T03:43:32.332Z
updatedAt: 2026-02-12T03:43:32.332Z
tags: ["claude-code"]
series: { id: "claude-code-guide", order: 7 }
---

파워 유저들은 Claude Code 자체를 최적화하고, 반복 작업을 자동화하여 생산성을 극한까지 끌어올립니다.

## 7.1. 시스템 프롬프트 슬림화 (ykdojo Tip #15)

Claude Code의 모든 행동은 수만 토큰에 달하는 거대한 시스템 프롬프트에 의해 결정됩니다. ykdojo는 이 시스템 프롬프트를 직접 수정하여 19k 토큰에서 10k 이하로 절반 가까이 줄이는 데 성공했습니다.

왜 시스템 프롬프트를 줄여야 하는가?

* 더 많은 코드 파일과 대화 기록을 컨텍스트에 담을 수 있음
* 응답 속도 향상 (처리할 토큰이 적음)
* 비용 절감 (토큰 사용량 감소)

ykdojo의 58가지 패치:

1. 장황한 예시: 도구 설명에 포함된 불필요하게 긴 예시
2. 반복적인 지시: 여러 곳에서 반복되는 동일한 지시사항
3. 과도한 안전 경고: 너무 자주 반복되는 경고 메시지
4. 사용하지 않는 도구 설명: 거의 사용되지 않는 도구의 긴 설명

패치 적용 방법:

```bash
# ykdojo의 저장소 클론
git clone https://github.com/ykdojo/claude-code-tips.git
cd claude-code-tips

# 패치 적용 스크립트 실행
./scripts/apply-patches.sh
```

⚠️ 경고: 전문가의 영역

시스템 프롬프트를 잘못 수정하면 Claude의 성능이 심각하게 저하될 수 있습니다.

## 7.2. 장시간 작업을 위한 수동 지수 백오프 (ykdojo Tip #17)

장시간 실행되는 작업을 Claude에게 맡길 때, 지수 백오프(Exponential Backoff) 전략을 사용하세요.

```text
1분 후 확인 → 2분 후 확인 → 4분 후 확인 → 8분 후 확인 → ...
```

## 7.3. 백그라운드에서 bash 명령 및 에이전트 실행 (ykdojo Tip #36)

### Ctrl+B: 백그라운드로 보내기

명령어가 실행 중일 때 `Ctrl+B`를 누르면 백그라운드로 이동합니다.

### 병렬 서브에이전트 활용

> "대규모 코드베이스를 분석해야 해. 3개의 서브에이전트를 백그라운드에서 실행하여 각각 다른 모듈을 분석하도록 해줘."

```text
# Claude가:
# - Agent 1: /src/auth 모듈 분석
# - Agent 2: /src/api 모듈 분석
# - Agent 3: /src/database 모듈 분석
# 모두 병렬로 실행
```

## 7.4. 자동화의 자동화 (ykdojo Tip #41)

ykdojo는 이를 "Automation of automation"이라고 부릅니다.

ykdojo의 자동화 여정:

1. Level 0: ChatGPT에서 코드를 복사하여 터미널에 붙여넣기
2. Level 1: ChatGPT 플러그인(Kaguya)을 만들어 자동 실행
3. Level 2: Claude Code 사용으로 터미널 통합
4. Level 3: 음성 전사 시스템 구축으로 타이핑 자동화
5. Level 4: CLAUDE.md로 반복 지시 자동화
6. Level 5: 커스텀 슬래시 명령어로 워크플로우 자동화
7. Level 6: Skills로 Claude의 자동 판단 자동화
8. Level 7: Hooks로 규칙 강제 자동화

ykdojo의 철학:

"같은 작업을 2-3번 반복하는 것은 괜찮습니다. 하지만 그 이상 반복한다면, 자동화할 방법을 찾으세요. 그리고 그 자동화 과정 자체도 자동화하세요."

## 7.5. Headless 모드로 CI/CD 통합 (Ado Tip #30)

Claude Code는 대화형 도구를 넘어, CI/CD 파이프라인에 통합할 수 있는 강력한 CLI 도구입니다.

Headless 모드 사용법:

```bash
# 기본 사용
claude -p "Fix the lint errors"

# 파이프라인 통합
git diff | claude -p "Explain these changes"

# JSON 출력
echo "Review this PR" | claude -p --json
```

CI/CD 통합 예시: GitHub Actions

`.github/workflows/claude-review.yml`:

```yaml
name: Claude Code Review
on:
  pull_request:
    types: [opened, synchronize]
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Install Claude Code
        run: curl -fsSL https://claude.ai/install.sh | sh

      - name: Review PR
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
        run: |
          git diff origin/main...HEAD | \
          claude -p "Review this PR and identify potential issues" \
          > review.md

      - name: Comment on PR
        uses: actions/github-script@v6
        with:
          script: |
            const fs = require('fs');
            const review = fs.readFileSync('review.md', 'utf8');
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: review
            });
```

Ado의 조언:

"Headless 모드는 AI를 파이프라인에 통합합니다. `-p` 플래그는 비대화형으로 실행하고 stdout으로 직접 출력합니다."
