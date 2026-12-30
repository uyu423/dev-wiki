---
title: "MongoDB hashed 샤드키 컬렉션에 ORDERED bulk 1,000건을 보내면 약 800번의 직렬 왕복이 된다"
description: "hashed 샤드키로 샤딩한 컬렉션에 ORDERED bulk를 보내면 mongos는 대상 shard가 바뀔 때마다 묶음을 끊고 응답을 기다린다. 그래서 shard 5개에서 1,000건이 약 800번의 직렬 왕복이 된다."
createdAt: 2026-11-05T02:20:00.000Z
updatedAt: 2026-11-05T02:20:00.000Z
tags: [mongodb, sharding, bulk-write, hashed-shard-key, mongos, spring-data-mongodb]
series: { id: mongodb-ops, order: 1 }
---

> [!NOTE]
> **기준 버전**: MongoDB 4.2 (소스 `r4.2.12` 태그, 4.2 공식 문서). 4.2는 2023-04-30에 지원이 끝났다(EOL). 4.4 이후 버전의 mongos 동작은 확인하지 않았다.[^unverified-v44]

## 요약

ORDERED bulk를 받은 mongos는 같은 shard로 가는 연속 구간만 한 묶음으로 보내고 그 응답을 받은 뒤에야 다음 묶음을 만든다. hashed 샤드키는 bulk 안에서 이웃한 문서를 여러 shard에 흩어 놓으므로 묶음이 거의 문서마다 끊긴다.

문서 $n$건, shard $S$개일 때 기대 왕복 수는 다음과 같다.

$$
1 + (n - 1)\left(1 - \frac{1}{S}\right)
$$

1,000건을 shard 5개에 보내면 **약 800번**이다. 순서에 의존하지 않는 bulk는 `BulkMode.UNORDERED`로 바꾸면 mongos가 shard별 묶음을 한 번에 동시에 보낸다.

## 배경 지식

### bulk 쓰기

bulk 쓰기는 insert, update, replace, delete 여러 건을 요청 하나에 담아 보내는 방법이다. 셸에서는 `db.collection.bulkWrite()`를 쓰고 Spring Data MongoDB에서는 `BulkOperations`를 쓴다. bulk에는 두 가지 모드가 있다.[^bulk]

| 모드 | 실행 방식 | 중간에 오류가 나면 |
|---|---|---|
| ordered (기본값) | 순서대로 하나씩 실행한다 | 남은 작업을 처리하지 않고 반환한다 |
| unordered | 병렬로 실행할 수 있다(보장하지 않음) | 남은 작업을 계속 처리한다 |

### mongos가 bulk를 shard별 하위 묶음으로 쪼갠다

샤드 클러스터에서 클라이언트는 mongos(라우터)에 접속한다. mongos는 bulk에 든 쓰기 하나하나의 샤드키를 보고 어느 shard로 갈지 정한다. 그다음 같은 shard로 가는 쓰기를 모아 shard마다 하위 묶음(child batch)을 만들어 보낸다.

클라이언트 입장에서는 요청이 한 번이다. 하지만 mongos와 shard 사이에서는 하위 묶음 수만큼 왕복이 생긴다. 이 글에서 말하는 왕복은 이 mongos ↔ shard 왕복이다.

### hashed 샤드키는 이웃 문서를 흩는다

hashed 샤드키는 필드 값을 해시한 값으로 청크를 나눈다. 4.2 공식 문서는 이렇게 쓴다.[^hashed]

> Post-hash, documents with "close" shard key values are unlikely to be on the same chunk or shard

같은 상품의 매장 1번 문서와 매장 2번 문서는 키가 비슷하지만 해시 뒤에는 서로 다른 shard에 있을 가능성이 높다. hashed 샤드키가 데이터를 고르게 퍼뜨리는 대신 치르는 비용이다.

## ORDERED와 UNORDERED는 묶음을 다르게 만든다

### mongos 소스가 정한 규칙

mongos는 `BatchWriteOp::targetBatch`에서 하위 묶음을 만든다.[^source] 주석은 ordered 규칙을 이렇게 적는다.

```cpp title="src/mongo/s/write_ops/batch_write_op.cpp"
// Targeting of ordered batches is a bit more complex - to respect the ordering of the
// batch, we can only send:
// A) a single targeted batch to one shard endpoint
// B) multiple targeted batches, but only containing targeted writes for a single write op
```

한 쓰기가 한 shard로만 가는 보통의 경우에는 A가 적용된다. 그래서 ordered 모드에서는 **같은 shard로 가는 연속 구간 하나가 왕복 한 번**이다. unordered 모드는 남은 쓰기를 전부 나눠 shard마다 하나씩 묶는다. 묶음을 자르는 조건은 셋이다.

- 하위 묶음 하나가 `kMaxWriteBatchSize`(100,000건)에 이르면 자른다
- 하위 묶음 하나가 16MB(`BSONObjMaxUserSize`)를 넘으면 자른다
- 같은 shard에 shard version이 다른 묶음이 필요하면 자른다

### 문서 8건으로 보는 예시

shard가 A, B, C 셋이고 문서 8건이 A, B, B, C, A, C, C, B 순서로 배정됐다고 하자. 배정은 예시값이다.

```mermaid
sequenceDiagram
    participant M as mongos
    participant A as shard A
    participant B as shard B
    participant C as shard C
    Note over M,C: ORDERED 6바퀴
    M->>A: d1
    A-->>M: 응답
    M->>B: d2, d3
    B-->>M: 응답
    M->>C: d4
    C-->>M: 응답
    Note over M,C: 같은 방식으로 3바퀴 더
    Note over M,C: UNORDERED 1바퀴
    par 동시에 보냄
        M->>A: d1, d5
    and
        M->>B: d2, d3, d8
    and
        M->>C: d4, d6, d7
    end
```

### 1,000건이 약 800번의 왕복이 되는 계산

ORDERED의 왕복 수는 묶음이 끊긴 횟수에 1을 더한 값이다. 이웃한 두 문서가 같은 shard에 있을 확률은 $1/S$이고 다를 확률은 $1 - 1/S$다. 1,000건이면 문서 사이 경계가 999곳이다. shard가 5개면 그중 4/5인 약 799곳에서 묶음이 끊긴다.[^unverified-chunk]

| shard 수 | ORDERED 기대 왕복 수 | UNORDERED 바퀴 수 | 동시 요청 수 |
|---:|---:|---:|---:|
| 2 | 500.5 | 1 | 2 |
| 3 | 667 | 1 | 3 |
| 4 | 750.25 | 1 | 4 |
| 5 | 800.2 | 1 | 5 |
| 6 | 833.5 | 1 | 6 |
| 8 | 875.125 | 1 | 8 |

> [!IMPORTANT]
> 쓰기 처리량을 늘리려고 shard를 추가하면 ORDERED bulk 하나는 오히려 더 잘게 쪼개진다.

## ORDERED bulk 하나의 수명은 모든 shard에 걸친다

shard 하나가 느려지면 그 bulk 전체가 멈춘다. shard 5개면 bulk 하나가 각 shard를 평균 160번(800 ÷ 5) 거친다. 그중 한 shard의 응답이 10배 느려지면 bulk는 그 느린 응답을 160번 차례로 기다린다.

아래 표는 초당 bulk 20개, 왕복 고정 비용 1ms, 문서 한 건 0.2ms로 잡고 리틀의 법칙으로 계산한 예시값이다.

| 상황 | bulk 하나의 시간 | 동시에 떠 있는 bulk 수 |
|---|---:|---:|
| ORDERED, 정상 | 1.0초 | 20 |
| ORDERED, shard 하나 느림 | 약 2.8초 | 약 56 |
| UNORDERED, 정상 | 41ms | 약 0.8 |
| UNORDERED, shard 하나 느림 | 410ms | 약 8 |

UNORDERED도 가장 느린 shard를 기다린다. 그래도 그 대기를 한 번만 치른다.

## Spring Data MongoDB 코드 예시

bulk를 만들기 전에 `_id`별로 마지막 값만 남기고 모드를 바꾼다.[^unverified-code]

```diff title="StoreInventoryWriter.kt"
 fun saveAll(items: List<StoreInventory>) {
-    val ops = mongoTemplate.bulkOps(BulkMode.ORDERED, StoreInventory::class.java)
-    items.forEach { item ->
+    val deduped = items.associateBy { it.id }.values.toList()
+    val ops = mongoTemplate.bulkOps(BulkMode.UNORDERED, StoreInventory::class.java)
+    deduped.forEach { item ->
```

UNORDERED는 오류가 나도 나머지를 계속 처리한다. 그래서 실패한 위치의 문서만 골라 다시 처리한다.

```kotlin title="StoreInventoryWriter.kt"
try {
    ops.execute()
} catch (e: BulkOperationException) {
    // index는 그 쓰기가 bulk에서 몇 번째인지 나타낸다
    val failed = e.errors.map { deduped[it.index] }
    retryOrDeadLetter(failed)
}
```

> [!TIP]
> 공식 Java 드라이버를 직접 쓰면 옵션 한 줄로 바꾼다. `BulkWriteOptions().ordered(false)`

> [!CAUTION]
> UNORDERED에서 한 bulk에 같은 문서가 두 번 들어가면 어느 쓰기가 마지막에 반영될지 기대할 수 없다.

## 실천 지침

- [x] bulk가 순서에 의존하는지 확인한다
- [x] 순서 의존이 없으면 ~~ORDERED~~ UNORDERED로 바꾼다
- [ ] 부분 실패 처리 코드를 함께 넣는다
  - 실패한 `index`만 재시도하거나 별도 큐로 보낸다
- [ ] shard를 늘리기 전에 ORDERED bulk가 있는지 찾는다

> [!WARNING]
> Spring Data MongoDB `bulkOps`와 셸 `bulkWrite()`의 기본 모드는 ordered다. 모드를 적지 않았다면 ORDERED로 돌고 있다.

## 직접 재현해 보기

실행으로 검증하지 않은 절차다. 아래 결과는 소스 기반의 예상이다.

<details>
<summary>재현 절차 펼치기</summary>

1. 로컬에 shard 5개짜리 클러스터를 띄운다.

   ```bash
   mlaunch init --replicaset --nodes 1 --sharded 5
   ```

2. mongos에 접속해 컬렉션을 hashed 샤드키로 샤딩한다.
3. 각 shard primary에서 `db.serverStatus().metrics.commands.update.total` 값을 기록한다.
4. `_id`가 서로 다른 replace 1,000건을 `{ ordered: true }`로 보낸다.
5. 각 shard의 같은 값을 다시 읽어 증가분을 모두 더한다.

</details>

## 관련 문서

자세한 내용은 [bulkWrite 문서](https://www.mongodb.com/docs/manual/reference/method/db.collection.bulkWrite/)에 있다.

- [재시도](/ko/dev/MongoDB/retry-writes-and-app-retry): 드라이버와 애플리케이션의 재시도
- [MongoDB 문서*mongodb.com*](https://www.mongodb.com/docs/)
{.links-list}

[^unverified-v44]: 4.4 이후 mongos의 묶음 규칙이 같은지는 확인하지 않았다. 근거는 4.2 소스와 4.2 문서다.
[^bulk]: [Bulk Write Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/bulk-write-operations.txt)의 Ordered vs Unordered Operations 절.
[^hashed]: [Hashed Sharding (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/hashed-sharding.txt)
[^source]: [batch_write_op.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/s/write_ops/batch_write_op.cpp) 263-292행 주석.
[^unverified-chunk]: 문서가 모든 shard에 고르게, 독립적으로 배정된다고 가정한 값이다. 청크가 한 shard에 몰리면 왕복 수가 줄어든다. 얼마나 줄어드는지는 계산하지 않았다.
[^unverified-code]: Kotlin 예시는 Spring Data MongoDB `BulkOperations` API로 작성했지만 실행하지 않았다.
