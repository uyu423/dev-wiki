---
title: "Ubuntu에서 Windows 원격 데스크톱 접속하기"
description: "설치 명령과 함께 비트맵 캐시 -b, 해상도 -g, 공유 디렉토리 -r처럼 자주 쓰는 옵션을 짧게 적었다."
createdAt: 2022-11-24T04:41:22.118Z
updatedAt: 2026-02-17T10:09:50.234Z
tags: ["ubuntu","windows","rdesktop"]
---

## Installation
```bash
sudo apt install rdesktop
```

## Recommand Usage
```bash
rdesktop -bg 800x920 hostname.com -r disk:share=/home/directory/share
```

- -b : 비트맵 캐시 활성화
- -g : 해상도 설정
- -r : 공유 디렉토리 설정
