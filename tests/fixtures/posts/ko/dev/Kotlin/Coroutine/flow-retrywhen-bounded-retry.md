---
title: "Kotlin Flow retryWhen으로 시도 횟수가 보장되는 재시도 만들기"
description: "retryWhen의 attempt는 0부터 시작한다. 시도 횟수를 정해 두는 방법을 정리한다."
createdAt: 2026-08-02T01:00:00.000Z
updatedAt: 2026-08-02T01:00:00.000Z
tags: [kotlin, coroutine]
---

임시 글이다. 3단계 분류를 확인한다.

## 횟수 제한

```kotlin title="Retry.kt"
flow.retryWhen { cause, attempt -> cause is IOException && attempt < 3 }
```
