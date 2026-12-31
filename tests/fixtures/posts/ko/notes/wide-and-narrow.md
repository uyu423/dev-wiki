---
title: "넓은 것과 좁은 것"
description: "도표, 표, 코드가 본문보다 넓거나 좁을 때를 확인하는 글"
createdAt: 2019-01-01T00:00:00.000Z
updatedAt: 2019-01-01T00:00:00.000Z
tags: []
---

## 좁은 도표

```mermaid
flowchart TD
  a[요청] --> b[응답]
```

## 넓은 도표

```mermaid
flowchart LR
  a[첫 번째 서버] --> b[두 번째 서버] --> c[세 번째 서버] --> d[네 번째 서버] --> e[다섯 번째 서버] --> f[여섯 번째 서버] --> g[일곱 번째 서버] --> h[여덟 번째 서버]
```

## 넓은 표와 코드

| 이름 | 값 |
|---|---|
| `spring.data.mongodb.auto-index-creation` | https://docs.spring.io/spring-data/mongodb/docs/current/reference/html/mapping-index-management |

> [!NOTE]
> 알림이다.

```kotlin
val result = collection.bulkWrite(documents.map { InsertOneModel(it) }, BulkWriteOptions().ordered(false).comment("a long line that does not fit the column"))
```
