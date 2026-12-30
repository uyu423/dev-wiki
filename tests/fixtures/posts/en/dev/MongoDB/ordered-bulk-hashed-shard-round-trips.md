---
title: "Sending a 1,000-document ORDERED bulk to a MongoDB collection with a hashed shard key costs about 800 serial round trips"
description: "When you send an ORDERED bulk to a collection sharded on a hashed shard key, mongos cuts the batch and waits for a response every time the target shard changes. With 5 shards, 1,000 documents turn into about 800 serial round trips."
createdAt: 2026-11-05T02:20:00.000Z
updatedAt: 2026-11-05T02:20:00.000Z
tags: [mongodb, sharding, bulk-write, hashed-shard-key, mongos, spring-data-mongodb]
series: { id: mongodb-ops, order: 1 }
---

> [!NOTE]
> **Version**: MongoDB 4.2 (source tag `r4.2.12` and the 4.2 manual). Support for 4.2 ended on 2023-04-30. I have not checked how mongos behaves in 4.4 and later.[^unverified-v44]

## Summary

Given an ORDERED bulk, mongos sends only a consecutive run of writes bound for the same shard, then waits for the response before it builds the next batch. A hashed shard key scatters neighboring documents across shards, so the batch breaks at almost every document.

For $n$ documents and $S$ shards, the expected number of round trips is:

$$
1 + (n - 1)\left(1 - \frac{1}{S}\right)
$$

Sending 1,000 documents to 5 shards takes **about 800 round trips**. If a bulk does not depend on order, switch it to `BulkMode.UNORDERED` and mongos sends one batch per shard, all at the same time.

## Background

### Bulk writes

A bulk write packs many inserts, updates, replaces, and deletes into one request. The shell uses `db.collection.bulkWrite()` and Spring Data MongoDB uses `BulkOperations`. There are two modes.[^bulk]

| Mode | How it runs | When a write fails |
|---|---|---|
| ordered (default) | One write at a time, in order | Returns without processing the rest |
| unordered | May run in parallel (not guaranteed) | Keeps processing the rest |

### mongos splits a bulk into child batches

In a sharded cluster, clients connect to mongos, the router. mongos reads the shard key of each write and decides which shard it belongs to. It then groups writes for the same shard into a child batch and sends it.

The client sees one request. Between mongos and the shards, there is one round trip per child batch. That mongos ↔ shard trip is what this article means by a round trip.

### A hashed shard key scatters neighbors

A hashed shard key splits chunks by the hash of a field value. The 4.2 manual puts it this way.[^hashed]

> Post-hash, documents with "close" shard key values are unlikely to be on the same chunk or shard

Store 1 and store 2 of the same product have similar keys, but after hashing they probably live on different shards. That is the price of spreading data evenly.

## ORDERED and UNORDERED build batches differently

### The rule in the mongos source

mongos builds child batches in `BatchWriteOp::targetBatch`.[^source] A comment there states the ordered rule.

```cpp title="src/mongo/s/write_ops/batch_write_op.cpp"
// Targeting of ordered batches is a bit more complex - to respect the ordering of the
// batch, we can only send:
// A) a single targeted batch to one shard endpoint
// B) multiple targeted batches, but only containing targeted writes for a single write op
```

Case A covers the usual write that targets a single shard. So in ordered mode, **each consecutive run for one shard costs one round trip**. Unordered mode targets every remaining write and groups them by shard. It cuts a batch in three cases.

- The child batch reaches `kMaxWriteBatchSize` (100,000 writes)
- The child batch exceeds 16MB (`BSONObjMaxUserSize`)
- The same shard needs a batch with a different shard version

### An example with 8 documents

Say there are three shards, A, B, and C, and 8 documents land on A, B, B, C, A, C, C, B in that order. The placement is made up.

```mermaid
sequenceDiagram
    participant M as mongos
    participant A as shard A
    participant B as shard B
    participant C as shard C
    Note over M,C: ORDERED, 6 rounds
    M->>A: d1
    A-->>M: response
    M->>B: d2, d3
    B-->>M: response
    M->>C: d4
    C-->>M: response
    Note over M,C: 3 more rounds the same way
    Note over M,C: UNORDERED, 1 round
    par sent together
        M->>A: d1, d5
    and
        M->>B: d2, d3, d8
    and
        M->>C: d4, d6, d7
    end
```

### How 1,000 documents become about 800 round trips

ORDERED round trips equal the number of breaks plus one. Two neighbors share a shard with probability $1/S$ and differ with probability $1 - 1/S$. With 1,000 documents there are 999 boundaries. On 5 shards, about 799 of them break the batch.[^unverified-chunk]

| Shards | Expected ORDERED round trips | UNORDERED rounds | Parallel requests |
|---:|---:|---:|---:|
| 2 | 500.5 | 1 | 2 |
| 3 | 667 | 1 | 3 |
| 4 | 750.25 | 1 | 4 |
| 5 | 800.2 | 1 | 5 |
| 6 | 833.5 | 1 | 6 |
| 8 | 875.125 | 1 | 8 |

> [!IMPORTANT]
> Adding shards to raise write throughput makes a single ORDERED bulk split into even smaller pieces.

## One ORDERED bulk spans every shard

If one shard slows down, the whole bulk stalls. With 5 shards, one bulk visits each shard about 160 times (800 ÷ 5). If one shard responds 10 times slower, the bulk waits for that slow response 160 times in a row.

The figures below are illustrative. They apply Little's law to 20 bulks per second, 1ms per round trip, and 0.2ms per document.

| Case | Time per bulk | Bulks in flight |
|---|---:|---:|
| ORDERED, normal | 1.0s | 20 |
| ORDERED, one slow shard | about 2.8s | about 56 |
| UNORDERED, normal | 41ms | about 0.8 |
| UNORDERED, one slow shard | 410ms | about 8 |

UNORDERED also waits for the slowest shard. It just pays for that wait once.

## Spring Data MongoDB example

Keep only the last value per `_id` before you build the bulk, then change the mode.[^unverified-code]

```diff title="StoreInventoryWriter.kt"
 fun saveAll(items: List<StoreInventory>) {
-    val ops = mongoTemplate.bulkOps(BulkMode.ORDERED, StoreInventory::class.java)
-    items.forEach { item ->
+    val deduped = items.associateBy { it.id }.values.toList()
+    val ops = mongoTemplate.bulkOps(BulkMode.UNORDERED, StoreInventory::class.java)
+    deduped.forEach { item ->
```

UNORDERED keeps going after an error, so pick out the failed positions and process only those again.

```kotlin title="StoreInventoryWriter.kt"
try {
    ops.execute()
} catch (e: BulkOperationException) {
    // index is the position of the write in the bulk
    val failed = e.errors.map { deduped[it.index] }
    retryOrDeadLetter(failed)
}
```

> [!TIP]
> With the official Java driver, one option is enough: `BulkWriteOptions().ordered(false)`

> [!CAUTION]
> If the same document appears twice in an UNORDERED bulk, you cannot predict which write lands last.

## Checklist

- [x] Check whether the bulk depends on order
- [x] If it does not, switch from ~~ORDERED~~ to UNORDERED
- [ ] Add code that handles partial failure
  - Retry only the failed `index`, or send it to a separate queue
- [ ] Look for ORDERED bulks before you add shards

> [!WARNING]
> Both Spring Data MongoDB `bulkOps` and the shell's `bulkWrite()` default to ordered. If you did not set a mode, you are running ORDERED.

## Reproduce it yourself

I have not run this procedure. The expected result comes from reading the source.

<details>
<summary>Show the steps</summary>

1. Start a local cluster with 5 shards.

   ```bash
   mlaunch init --replicaset --nodes 1 --sharded 5
   ```

2. Connect to mongos and shard the collection on a hashed key.
3. Record `db.serverStatus().metrics.commands.update.total` on each shard primary.
4. Send 1,000 replaces with distinct `_id` values and `{ ordered: true }`.
5. Read the same counter on each shard again and add up the increases.

</details>

[^unverified-v44]: I have not checked whether mongos 4.4 and later batches the same way. The evidence is the 4.2 source and manual.
[^bulk]: [Bulk Write Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/bulk-write-operations.txt), section Ordered vs Unordered Operations.
[^hashed]: [Hashed Sharding (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/hashed-sharding.txt)
[^source]: [batch_write_op.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/s/write_ops/batch_write_op.cpp), comment on lines 263-292.
[^unverified-chunk]: Assumes documents are spread evenly and independently over all shards. If chunks pile up on one shard, there are fewer round trips. I did not calculate how many fewer.
[^unverified-code]: The Kotlin code uses the Spring Data MongoDB `BulkOperations` API, but I have not run it.
