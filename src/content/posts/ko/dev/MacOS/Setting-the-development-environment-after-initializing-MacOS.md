---
title: "macOS 초기화 후 개발 환경 세팅"
description: "회사 맥북을 초기화하며 남긴 체크리스트다. 재설치, 키보드 설정부터 Homebrew, zsh, Vim, IDE, Claude Code까지 순서대로 적었다."
createdAt: 2022-11-24T04:40:34.287Z
updatedAt: 2026-06-23T06:35:28.167Z
tags: ["macos"]
---

> 2018.03.10 회사에서 지급받은 맥북프로 초기화 진행 하면서 기록\
> 2020.04.02 에 17년형 MacBook Pro 에서 19년형 MacBook Pro 로 교체하면서 업데이트 함

## 초기화 및 재설치

- 맥북 재시동 후 `cmd` + `r` 누르고 있으면 관련 메뉴 진입 가능
- 디스크 유틸리티에서 하드 디스크 파티션 지운 후 재편성
  - 파일 시스템 결정 시 대소문자 구분 옵션과 구분하지 않음 옵션이 있는데, 구분하지 않음 옵션을 선택
  - 대소문자 구분 옵션 선택시 일부 Mac Application 에서 문제가 발생 할 수도 있음
- 디스크 유틸리티를 탈주 후 MacOS 다시 설치 선택. (인터넷 연결 필요)
- 설치까지 한 30 분 가량 걸림

## 재설치 마무리

- 재설치 완료 후 국가 선택 - 대한민국
- 키보드 레이아웃 - 한국어 (두벌식)
- 인터넷 연결 - 우선 와이파이
- Apple 계정 연결 및 MacOS 사용자 계정 생성
- 시간대, 하드디스크 암호화, 시리 사용 설정 등 입맛대로 설정

## MacOS 환경 설정

### 한-영 전환 단축키 변경

- 시스템 환경 설정 - 키보드 - 단축키 - 입력 소스

### 키보드 키 반복 설정

- 시스템 환경 설정 - 키보드 - 키보드에서 `키 반복`, `반복 지연 시간` 조절
  - 키반복은 제일 빠르게
  - 반복 지연 시간은 제일 짧은거에서 한칸 왼쪽이 좋은 듯

### F1, F2 키를 표준 기능 키로 사용

- 시스템 환경 설정 - 키보드 - 키보드에서 `F1, F2 등의 키를 표준 기능 키로 사용` 체크
- 터치바 모델은 해당사항 없음

## 개발 환경 설정

> 지극히 개인적인 개발 환경 설정 by Yowu

### Font

- Monospace 기본 폰트는 [Ubuntu Mono](https://assets.ubuntu.com/v1/0cef8205-ubuntu-font-family-0.83.zip)
- IDE 개발용 폰트는 [Ubuntu Mono Ligaturized](https://github.com/datavis-tech/ubuntu-mono-ligaturized)
  - 합자 포함

### Chrome

- 나는 이제 구글 크롬의 노예
- https://chrome.com
- 설치 후 계정 연결

### Ghostty or cmux

- iTerm2 is gone
- ghostty
  - https://ghostty.org/
- cmux
  - https://cmux.com/ko
  - cmux 가 ghostty 기반이라 설정 공유 가능
- [ghostty-terminal-config](/ko/notes/ghostty-terminal-config) ghostty 설정 참고
  - 위 링크 내의 Elice DigitalCoding ver.H font: 폰트 추천
    
### Raycast

- MacOS 기본 Spotlight 대신 사용
- https://www.raycast.com

### Karabiner

- ESC to English 등 키보드 맵핑 유틸
- [Setting-up-ESC-to-English-in-MacOS](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS) 참고

### Homebrew

- MacOS 계의 apt
- https://brew.sh

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### git

```bash
brew install git
```

### zsh & oh my zsh

#### zsh

```bash
brew install zsh && chsh -s `which zsh`
```

- zsh 시 올바르지 않은 shell 에러 발생 시 `/etc/shells` 에 which zsh 의 결과 값 추가
- [zsh 설치와 유용한 플러그인](https://github.com/uyu423/TIL/blob/master/Terminal/zsh-%EC%84%A4%EC%B9%98-%ED%9B%84-%EC%9C%A0%EC%9A%A9%ED%95%9C-%ED%94%8C%EB%9F%AC%EA%B7%B8%EC%9D%B8.md) 참고

#### oh my zsh

```bash
sh -c "$(curl -fsSL https://raw.githubusercontent.com/ohmyzsh/ohmyzsh/master/tools/install.sh)"
```

- 참고: https://ohmyz.sh/#install
- 테마: https://github.com/romkatv/powerlevel10k

```bash
git clone --depth=1 https://github.com/romkatv/powerlevel10k.git "${ZSH_CUSTOM:-$HOME/.oh-my-zsh/custom}/themes/powerlevel10k"
```

- `~/.zshrc` 에서 

### Vim (with Plugins)

```bash
brew install vim && echo alias vi="/usr/local/bin/vim" >> ~/.zshrc && source ~/.zshrc
```

- 플러그인 쪽은 https://github.com/uyu423/vimrc-vundle-script 참고

### IntelliJ

- https://lp.jetbrains.com/intellij-idea-promo
- Plugins
  - Lombok
  - IdeaVim
  - Material Theme UI
  - Git Tool Box
  - GitHub Copilot
  - MyBatisX
  - Nest
  - eslint / prettier / ktlint
  - CodeGlance (Optional)
  - Code Map (Optional)
  - Rainbow Brakets (Optional)

### Visual Studio Code

- https://code.visualstudio.com
- `code` shell command 추가
  - `cmd` + `shift` + `p`
  - Shell Command: Install 'code' command in PATH
- [vscode 초기설정](https://github.com/uyu423/TIL/blob/master/VsCode/vscode%20%EC%B4%88%EA%B8%B0%20%EC%84%B8%ED%8C%85%20%EB%B0%8F%20%EC%B6%94%EC%B2%9C%20%ED%94%8C%EB%9F%AC%EA%B7%B8%EC%9D%B8.md) 문서와 [vscode 환경설정 json](https://github.com/uyu423/TIL/blob/master/VsCode/vscode%20%EA%B0%9C%EC%9D%B8%ED%99%94%20%EC%84%A4%EC%A0%95%20json.md) 문서 참고
- 혹은 계정 연동으로 설정 Sync 가 되어 있다면 로그인하여 연동 진행

### GitKraken

- https://www.gitkraken.com/download/mac
- Github Login 후 [GitKraken 에서 Group 의 Private Repository Clone 하기](https://github.com/uyu423/TIL/blob/master/git%EA%B3%BC%20Github/GitKraken%EC%97%90%EC%84%9C%20Group%EC%9D%98%20Private%20Repository%20Clone%ED%95%98%EA%B8%B0.md) 참고

### Node.js

- https://nodejs.org
- 이젠 `nvs` 를 사용하자
  - https://github.com/jasongin/nvs
    ```bash
    export NVS_HOME="$HOME/.nvs"
    git clone https://github.com/jasongin/nvs "$NVS_HOME"
    . "$NVS_HOME/nvs.sh" install
    ```
  - nvs 설치 후 shell profile 에서 `nvs auto on` 을 넣어두면 디렉토리의 `.node_version` 을 읽어 자동으로 해당하는 node 버전으로 맞춰준다.
  
### Colima

- Docker 라이센스 이슈로 Colima 로 대체
- [https://wiki.yowu.dev/ko/dev/Docker/docker-engine-alternative-colima](/ko/dev/Docker/docker-engine-alternative-colima)

### Skitch

- MacOS 의 기본 스크린샷 기능을 대체
- 화살표, 네모 박스, 강조 표시 등이 편리함
- [App Store](https://apps.apple.com/kr/app/skitch-%EC%82%AC%EC%A7%84-%EC%B0%8D%EA%B8%B0-%ED%91%9C%EC%8B%9D-%EB%B3%B4%EB%82%B4%EA%B8%B0/id425955336?mt=12)

### Redis Insight

- App Store 에서 설치하는 것이 가장 간단

### MongoDB Compass

- https://www.mongodb.com/try/download/compass

### Claude Code

- `curl -fsSL https://claude.ai/install.sh | bash`

## 기타 환경 설정

### Zoom

- https://www.zoom.us/ko/download#client_4meeting

### BetterDisplay

- 일부 외장 모니터에서 HiDPI 설정이 안될 때 사용
- https://github.com/waydabber/BetterDisplay

## 더 이상 사용하지 않음

### Paw

- API Documentaion & Testing Tool
- https://paw.cloud

### Charles

- HTTP Comunication Proxy Hooking
- https://www.charlesproxy.com/

### FortiClient for MacOS

- VPN Client
- https://www.forticlient.com/downloads

### Slack

- https://slack.com/downloads/osx

### Hangout

- https://get.google.com/chat/
