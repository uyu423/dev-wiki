---
title: "WSL2에 GitKraken 설치하기"
description: "의존성 체크 실패, OAuth 로그인 실패, 한글 폰트와 이모지가 안 나오는 문제까지 설치하며 만나는 것들을 적었다."
createdAt: 2023-02-26T10:40:06.640Z
updatedAt: 2023-02-26T10:40:06.640Z
tags: ["gitkraken","wsl2","git"]
---

## Install

```bash
wget https://release.gitkraken.com/linux/gitkraken-amd64.deb
sudo apt install ./gitkraken-amd64.deb
```

> 의존성 체크 실패날 경우
> 
> ```bash
> wget https://release.gitkraken.com/linux/gitkraken-amd64.deb
> ```

## 실행

```sh
gitkraken
```

> - OAuth 로그인 시 실패나는 경우가 있는데, GitKraken의 OAuth Token을 직접 입력해줘야함. 
>   - WSL2 환경에서 OAuth 토큰을 어떻게 획득해야하는지는 개인기로 돌파 필요

## 추가 설치

한글 폰트와 이모지 안나올 수 있음

```bash
sudo apt install fonts-noto-color-emoji fonts-noto
```
