---
title: "MongoDB 쓰기 재시도는 두 층에서 곱해진다: 애플리케이션 재시도 × retryWrites, socketTimeoutMS는 클라이언트만 포기시킨다"
description: "애플리케이션 재시도와 드라이버 retryWrites는 따로 일어나 곱해진다. socketTimeoutMS는 클라이언트만 기다리기를 그만두게 한다. 그래서 서버에서 겹쳐 도는 쓰기 사본은 애플리케이션 실행 수만큼 생긴다."
createdAt: 2026-11-05T03:00:00.000Z
updatedAt: 2026-11-20T03:00:00.000Z
tags: [mongodb, retryable-writes, java-driver, spring-kafka]
series: { id: mongodb-ops, order: 2 }
---

임시 글이다. 앞 글은 [ORDERED bulk와 hashed 샤드키](/ko/dev/MongoDB/ordered-bulk-hashed-shard-round-trips#요약)다.

## 재시도 두 층

애플리케이션 재시도와 드라이버 재시도는 따로 일어난다.
