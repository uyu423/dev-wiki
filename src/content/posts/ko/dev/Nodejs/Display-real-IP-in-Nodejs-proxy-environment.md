---
title: "Node.js에서 proxy 뒤의 실제 IP 기록하기"
description: "nginx 뒤에서 pm2로 앱을 돌리니 로그의 IP가 전부 127.0.0.1로 찍혔다. Express의 proxy 설정 문서를 따라 해결한다."
createdAt: 2022-11-24T04:40:49.169Z
updatedAt: 2026-02-17T10:09:05.693Z
tags: ["nodejs","proxy"]
---

- `nginx`를 proxy server로 사용하고 `pm2`를 사용해 `nginx` 뒤에서 앱을 구동하다로 구동하다 보니 log의 ip가 모두 127.0.0.1 로 찍힌다. 이를 해결해보자

```javascript
const express = require('express');
const morgan = require('morgan');

const app = express();

app.enable('trust proxy');
app.set('trust proxy', () => true);
app.use(morgan('combined'));

// 223.62.8.96 - - [08/May/2017:08:38:09 +0000] "GET /?query=%EB%AA%A9%EB%8F%99 HTTP/1.0" 200 4577 "-" "okhttp/3.4.1"
```

- http://expressjs.com/ko/guide/behind-proxies.html
- https://github.com/expressjs/morgan/issues/114
