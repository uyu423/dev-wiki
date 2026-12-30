---
title: "Claude Code 가이드 03: 생산성을 높이는 기술"
description: "타이핑 대신 음성으로 지시하기, 터미널 출력 빼내기, 전체 선택 붙여넣기, 마크다운과 Notion 활용법을 다룬다."
createdAt: 2026-02-12T03:41:16.075Z
updatedAt: 2026-02-12T03:56:17.116Z
tags: ["claude-code"]
series: { id: "claude-code-guide", order: 3 }
---

이 장에서는 타이핑 시간을 줄이고, 정보 전달 속도를 높이며, 반복 작업을 자동화하는 파워 유저들의 핵심 기술을 다룹니다. 이 기술들을 익히면 Claude Code와의 협업 속도가 2배 이상 빨라집니다.

## 3.1. 음성으로 코딩하기 (ykdojo Tip #2)

ykdojo가 가장 혁신적이라고 평가하는 기술은 음성 코딩입니다. 타이핑보다 말이 훨씬 빠르기 때문입니다. 평균적으로 사람은 분당 40단어를 타이핑하지만, 분당 150단어를 말할 수 있습니다. 이는 3.75배의 속도 차이입니다.

### ykdojo의 커스텀 음성 전사 시스템

ykdojo는 Claude Code를 사용하여 자신만의 음성 전사 시스템을 구축했습니다. 이 시스템은:

1. 키보드 단축키(예: Cmd+Shift+Space)를 누르면 녹음 시작
2. 다시 누르면 녹음 종료 및 전사 시작
3. 전사된 텍스트를 현재 커서 위치에 자동 삽입

사용 가능한 도구들:

| 도구 | 플랫폼 | 특징 | 가격 |
| --- | --- | --- | --- |
| superwhisper | macOS | 로컬 처리, 빠름, 정확함 | $30 일회성 |
| MacWhisper | macOS | OpenAI Whisper 기반 | 무료/프리미엄 |
| ykdojo's Custom Tool | macOS | Claude Code로 제작, 완전 커스터마이징 | 오픈소스 |
| Windows Speech Recognition | Windows | 내장, 무료 | 무료 |

음성 코딩 워크플로우 예시:

```text
[음성] "Claude, 사용자 인증 미들웨어를 만들어줘.
JWT 토큰을 검증하고, 유효하지 않으면 401 에러를 반환해.
Express.js를 사용하고, TypeScript로 작성해줘."
[Claude가 즉시 코드 생성]
```

ykdojo의 조언:

"약간의 발음 오류나 문법 실수는 Claude가 맥락으로 이해하므로 완벽할 필요 없습니다. 생각의 흐름을 끊지 않고 바로 말하세요."

## 3.2. 터미널 출력 추출의 기술 (ykdojo Tip #6)

Claude가 생성한 긴 출력을 효율적으로 추출하고 활용하는 방법입니다.

### 방법 1: pbcopy/pbpaste (macOS/Linux)

```bash
# Claude의 마지막 출력을 클립보드로 복사
> "마지막 출력을 pbcopy로 복사해줘"

# 또는 직접 명령어 실행
> !claude -r | tail -n 50 | pbcopy
```

### 방법 2: VS Code로 바로 열기

```bash
# Claude가 생성한 코드를 임시 파일로 저장하고 VS Code에서 열기
> "이 코드를 temp.ts 파일로 저장하고 VS Code로 열어줘"
```

### 방법 3: GitHub Desktop으로 변경 사항 검토

```bash
# Claude가 여러 파일을 수정한 후
> "GitHub Desktop을 열어줘"

# 또는
> !open -a "GitHub Desktop"
```

ykdojo의 워크플로우:

1. Claude에게 코드 작성 요청
2. GitHub Desktop으로 변경 사항 검토
3. 문제가 있으면 특정 파일만 되돌리기
4. Claude에게 "이 파일만 다시 수정해줘"라고 요청

## 3.3. Cmd+A/Ctrl+A: 전체 선택의 힘 (ykdojo Tip #10)

웹 페이지나 문서의 내용을 빠르게 컨텍스트에 넣고 싶을 때, Cmd+A (macOS) 또는 Ctrl+A (Windows/Linux)로 전체를 선택하고 복사하여 Claude Code에 붙여넣으세요.

### 실제 사례: 접근이 막힌 웹사이트

ykdojo는 Claude의 네이티브 브라우저로 접근이 막힌 웹사이트의 내용을 가져오기 위해 Gemini CLI를 사용했습니다.

### 또 다른 활용: 긴 문서 요약

```text
# PDF나 웹 페이지의 내용을 전체 복사한 후
> "이 논문의 핵심 내용을 3개의 불릿 포인트로 요약해줘"
```

## 3.4. 마크다운과 Notion 활용 (ykdojo Tip #19, #20)

### Tip #19: 마크다운 활용

Claude Code는 마크다운을 완벽하게 지원합니다. 복잡한 구조의 정보를 전달할 때 마크다운을 사용하면 Claude가 더 정확하게 이해합니다.

### Tip #20: Notion으로 링크 보존

Slack이나 다른 곳에서 링크가 포함된 텍스트를 복사하여 Claude Code에 직접 붙여넣으면 링크가 사라집니다. 하지만 Notion에 먼저 붙여넣은 후, Notion에서 복사하면 마크다운 형식으로 변환되어 링크가 보존됩니다.

## 3.5. 키보드 단축키 완전 정복 (Ado Tip #5, #6, #7, #8, ykdojo Tip #38)

### 필수 단축키 (Ado의 추천)

| 단축키 | 기능 | 사용 시점 |
| --- | --- | --- |
| Esc Esc | 대화/코드 되감기 (Undo) | 잘못된 변경 즉시 되돌리기 |
| Ctrl+R | 역방향 검색 (명령어 히스토리) | 이전에 사용한 프롬프트 재사용 |
| Ctrl+S | 프롬프트 임시 저장 (Stash) | 작성 중인 프롬프트를 나중을 위해 보관 |
| Tab / Enter | 프롬프트 제안 수락 | Claude가 제안한 다음 작업 즉시 실행 |

### Double Esc: 되감기의 마법 (Ado Tip #5)

Claude가 잘못된 코드를 작성했거나, 원하지 않는 파일을 삭제했을 때, `Esc`를 두 번 빠르게 누르면 마지막 작업을 되돌립니다.

### Ctrl+R: 역방향 검색 (Ado Tip #6)

터미널의 Ctrl+R처럼, Claude Code에서도 이전에 사용한 프롬프트를 검색할 수 있습니다.

### Prompt Stashing: 프롬프트 임시 저장 (Ado Tip #7)

긴 프롬프트를 작성하던 중, 갑자기 다른 작업을 해야 할 때 `Ctrl+S`로 임시 저장할 수 있습니다.

### Prompt Suggestions: 다음 작업 예측 (Ado Tip #8)

Claude는 현재 컨텍스트를 바탕으로 다음에 할 작업을 예측하여 제안합니다. 제안이 표시되면 `Tab` 또는 `Enter`를 눌러 즉시 수락할 수 있습니다.

## 3.6. Vim 모드로 프롬프트 편집 (Ado Tip #13)

Vim 사용자라면 `/vim` 명령어로 Vim 모드를 활성화할 수 있습니다.

Vim 모드에서 사용 가능한 명령:

```text
hjkl : 커서 이동
w, b : 단어 단위 이동
0, $ : 줄 시작/끝으로 이동
dd : 줄 삭제
yy : 줄 복사
p : 붙여넣기
i, a : 삽입 모드
Esc : 일반 모드
```

## 3.7. 입력 박스 탐색 및 편집 (ykdojo Tip #38)

### 탐색 단축키

| 단축키 | 기능 |
| --- | --- |
| Ctrl+A | 줄 시작으로 이동 |
| Ctrl+E | 줄 끝으로 이동 |
| Option+Left/Right (Mac) | 단어 단위 이동 |
| Alt+Left/Right (Linux/Windows) | 단어 단위 이동 |

### 편집 단축키

| 단축키 | 기능 |
| --- | --- |
| Ctrl+W | 이전 단어 삭제 |
| Ctrl+U | 커서부터 줄 시작까지 삭제 |
| Ctrl+K | 커서부터 줄 끝까지 삭제 |
| Ctrl+C / Ctrl+L | 현재 입력 지우기 |
| Ctrl+G | 외부 에디터에서 프롬프트 편집 |

### Ctrl+G: 외부 에디터로 편집

매우 긴 프롬프트를 작성해야 할 때, `Ctrl+G`를 누르면 `$EDITOR` 환경 변수에 설정된 에디터가 열립니다.

```bash
# ~/.zshrc 또는 ~/.bashrc에 추가
export EDITOR=vim  # 또는 code, nano, nvim 등
```

### 이미지 붙여넣기

| 플랫폼 | 단축키 |
| --- | --- |
| Mac | Ctrl+V (주의: Cmd+V가 아님) |
| Linux | Ctrl+V |
| Windows | Alt+V |

### 여러 줄 입력

가장 간단한 방법: `\` 입력 후 Enter → 새 줄 생성

또는 `/terminal-setup`으로 터미널별 설정 확인 (Mac Terminal.app에서는 Option+Enter)
