---
title: "macOS 업데이트 후 git의 xcrun: error 해결"
description: "업데이트할 때마다 곧잘 생기는 invalid active developer path 에러는 Xcode Command Line Tools를 다시 설치하면 해결된다."
createdAt: 2022-12-19T14:50:03.519Z
updatedAt: 2026-02-17T10:08:52.990Z
tags: []
---

## 이슈

- MacOS 업데이트 이후 `git` CLI 명령어 실행시 아래와 같은 에러가 발생한다.

> [!CAUTION]
> xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun

## 해결

- `명렁어 라인 도구`를 다시 설치하면 해결된다. (Xcode Command Line tools)
- 터미널에서 다음을 입력

```bash
xcode-select --install
```

## 스크린샷

![MacOS 업데이트 이후 xcrun: error 이슈 해결: 스크린샷](/files/xcrun-error-1.png)\
![MacOS 업데이트 이후 xcrun: error 이슈 해결: 스크린샷 (2)](/files/xcrun-error-2.png)\
![MacOS 업데이트 이후 xcrun: error 이슈 해결: 스크린샷 (3)](/files/xcrun-error-3.png)
