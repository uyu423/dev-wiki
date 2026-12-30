---
title: "EUC-KR 인코딩을 UTF-8 로 바꾸는 명령어"
description: ""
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
