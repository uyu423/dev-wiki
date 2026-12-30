---
title: "MongoDB WiredTiger 스냅샷의 pause 루프는 실행 대기 스레드가 코어보다 많으면 livelock을 만들 수 있다"
description: "WiredTiger가 스냅샷을 만들 때 쓰는 pause 루프에는 yield도 반복 상한도 없다. 그래서 실행 대기 스레드가 코어보다 많으면 CPU를 다 쓰면서 아무 작업도 끝내지 못하는 livelock이 생길 수 있다."
createdAt: 2026-11-05T04:00:00.000Z
updatedAt: 2026-11-05T04:00:00.000Z
tags: [mongodb, wiredtiger, livelock, troubleshooting]
series: { id: mongodb-ops, order: 3 }
---

임시 글이다.

## pause 루프

실행 대기 스레드가 코어보다 많으면 livelock이 생길 수 있다.
