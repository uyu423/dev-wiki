---
title: "EUC-KR 파일을 UTF-8로 바꾸는 iconv 명령어"
description: "터미널에서 iconv에 원본 인코딩과 대상 인코딩을 지정해 파일을 변환하는 명령과 예시를 짧게 적어 둔 메모다."
createdAt: 2022-11-24T04:41:07.577Z
updatedAt: 2026-02-17T10:09:30.259Z
tags: ["encoding","terminal"]
---

## bash CLI

> `iconv -f encoding [-t encoding] [inputfile] ...`

### Example

```bash
iconv -f euc-kr -t utf-8 update_needed_users.csv > update_needed_users_utf8.csv
```
