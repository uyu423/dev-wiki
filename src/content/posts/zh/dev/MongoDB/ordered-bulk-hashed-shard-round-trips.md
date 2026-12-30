---
title: "向 MongoDB hashed 分片键集合发送 1,000 条 ORDERED bulk，会变成约 800 次串行往返"
description: "向以 hashed 分片键分片的集合发送 ORDERED bulk 时，目标 shard 每变一次，mongos 就切断批次并等待响应。因此在 5 个 shard 上，1,000 条会变成约 800 次串行往返。"
createdAt: 2026-11-05T02:20:00.000Z
updatedAt: 2026-11-05T02:20:00.000Z
tags: [mongodb, sharding, bulk-write, hashed-shard-key, mongos, spring-data-mongodb]
series: { id: mongodb-ops, order: 1 }
---

> [!NOTE]
> **适用版本**：MongoDB 4.2（源码 `r4.2.12` 标签，4.2 官方文档）。4.2 已于 2023-04-30 停止支持。4.4 之后版本的 mongos 行为未经确认。[^unverified-v44]

## 摘要

mongos 收到 ORDERED bulk 后，只把发往同一 shard 的连续区间作为一个批次发送，收到响应后才构建下一个批次。hashed 分片键会把 bulk 中相邻的文档分散到多个 shard，所以批次几乎在每个文档处都会断开。

当文档为 $n$ 条、shard 为 $S$ 个时，期望往返次数如下。

$$
1 + (n - 1)\left(1 - \frac{1}{S}\right)
$$

向 5 个 shard 发送 1,000 条，约需 **800 次**往返。如果 bulk 不依赖顺序，改用 `BulkMode.UNORDERED` 后，mongos 会一次性同时发送各 shard 的批次。

## 背景知识

### bulk 写入

bulk 写入是把多条 insert、update、replace、delete 放进一个请求发送的方法。在 shell 中使用 `db.collection.bulkWrite()`，在 Spring Data MongoDB 中使用 `BulkOperations`。它有两种模式。[^bulk]

| 模式 | 执行方式 | 中途出错时 |
|---|---|---|
| ordered（默认） | 按顺序逐条执行 | 不处理剩余操作，直接返回 |
| unordered | 可以并行执行（不保证） | 继续处理剩余操作 |

### mongos 把 bulk 按 shard 拆成子批次

在分片集群中，客户端连接的是 mongos（路由器）。mongos 查看每条写入的分片键，决定它该发往哪个 shard。然后把发往同一 shard 的写入汇集成子批次（child batch）发送。

从客户端看，请求只有一次。但在 mongos 与 shard 之间，子批次有多少个，往返就有多少次。本文所说的往返，就是指 mongos ↔ shard 之间的往返。

### hashed 分片键会打散相邻文档

hashed 分片键按字段值的哈希值划分 chunk。4.2 官方文档这样写道。[^hashed]

> Post-hash, documents with "close" shard key values are unlikely to be on the same chunk or shard

同一商品的 1 号门店文档和 2 号门店文档键值相近，但哈希之后很可能位于不同的 shard。这是 hashed 分片键均匀分布数据所付出的代价。

## ORDERED 与 UNORDERED 构建批次的方式不同

### mongos 源码规定的规则

mongos 在 `BatchWriteOp::targetBatch` 中构建子批次。[^source] 注释这样说明 ordered 规则。

```cpp title="src/mongo/s/write_ops/batch_write_op.cpp"
// Targeting of ordered batches is a bit more complex - to respect the ordering of the
// batch, we can only send:
// A) a single targeted batch to one shard endpoint
// B) multiple targeted batches, but only containing targeted writes for a single write op
```

一条写入只发往一个 shard 的常见情况适用 A。因此在 ordered 模式下，**发往同一 shard 的一段连续区间就是一次往返**。unordered 模式会分配所有剩余写入，每个 shard 合成一个批次。切断批次的条件有三个。

- 子批次达到 `kMaxWriteBatchSize`（100,000 条）
- 子批次超过 16MB（`BSONObjMaxUserSize`）
- 同一 shard 需要 shard version 不同的批次

### 用 8 条文档举例

假设有 A、B、C 三个 shard，8 条文档依次分配到 A、B、B、C、A、C、C、B。此分配仅为示例。

```mermaid
sequenceDiagram
    participant M as mongos
    participant A as shard A
    participant B as shard B
    participant C as shard C
    Note over M,C: ORDERED 6 轮
    M->>A: d1
    A-->>M: 响应
    M->>B: d2, d3
    B-->>M: 响应
    M->>C: d4
    C-->>M: 响应
    Note over M,C: 以同样方式再进行 3 轮
    Note over M,C: UNORDERED 1 轮
    par 同时发送
        M->>A: d1, d5
    and
        M->>B: d2, d3, d8
    and
        M->>C: d4, d6, d7
    end
```

### 1,000 条变成约 800 次往返的计算

ORDERED 的往返次数等于批次断开的次数加 1。相邻两条文档位于同一 shard 的概率是 $1/S$，不同的概率是 $1 - 1/S$。1,000 条文档之间有 999 个边界。若有 5 个 shard，其中约 799 处会断开。[^unverified-chunk]

| shard 数 | ORDERED 期望往返次数 | UNORDERED 轮数 | 同时请求数 |
|---:|---:|---:|---:|
| 2 | 500.5 | 1 | 2 |
| 3 | 667 | 1 | 3 |
| 4 | 750.25 | 1 | 4 |
| 5 | 800.2 | 1 | 5 |
| 6 | 833.5 | 1 | 6 |
| 8 | 875.125 | 1 | 8 |

> [!IMPORTANT]
> 为了提高写入吞吐量而增加 shard，反而会让单个 ORDERED bulk 被切得更碎。

## 一个 ORDERED bulk 的生命周期横跨所有 shard

只要一个 shard 变慢，整个 bulk 就会停住。有 5 个 shard 时，一个 bulk 平均经过每个 shard 160 次（800 ÷ 5）。如果其中一个 shard 的响应慢了 10 倍，bulk 就要依次等待 160 次慢响应。

下表是示例值：每秒 20 个 bulk，每次往返固定开销 1ms，每条文档 0.2ms，用利特尔法则计算得出。

| 情况 | 单个 bulk 的时间 | 同时进行的 bulk 数 |
|---|---:|---:|
| ORDERED，正常 | 1.0 秒 | 20 |
| ORDERED，一个 shard 变慢 | 约 2.8 秒 | 约 56 |
| UNORDERED，正常 | 41ms | 约 0.8 |
| UNORDERED，一个 shard 变慢 | 410ms | 约 8 |

UNORDERED 同样要等最慢的 shard，但只需等一次。

## Spring Data MongoDB 代码示例

在构建 bulk 之前，每个 `_id` 只保留最后一个值，然后更改模式。[^unverified-code]

```diff title="StoreInventoryWriter.kt"
 fun saveAll(items: List<StoreInventory>) {
-    val ops = mongoTemplate.bulkOps(BulkMode.ORDERED, StoreInventory::class.java)
-    items.forEach { item ->
+    val deduped = items.associateBy { it.id }.values.toList()
+    val ops = mongoTemplate.bulkOps(BulkMode.UNORDERED, StoreInventory::class.java)
+    deduped.forEach { item ->
```

UNORDERED 出错后仍会继续处理剩余操作。因此只挑出失败位置的文档重新处理。

```kotlin title="StoreInventoryWriter.kt"
try {
    ops.execute()
} catch (e: BulkOperationException) {
    // index 表示该写入在 bulk 中的位置
    val failed = e.errors.map { deduped[it.index] }
    retryOrDeadLetter(failed)
}
```

> [!TIP]
> 直接使用官方 Java 驱动时，一行选项即可更改：`BulkWriteOptions().ordered(false)`

> [!CAUTION]
> 在 UNORDERED 模式下，如果同一文档在一个 bulk 中出现两次，无法预期哪次写入最后生效。

## 实践清单

- [x] 确认 bulk 是否依赖顺序
- [x] 如果不依赖顺序，把 ~~ORDERED~~ 改为 UNORDERED
- [ ] 同时加入处理部分失败的代码
  - 只重试失败的 `index`，或发送到单独的队列
- [ ] 增加 shard 之前，先查找是否存在 ORDERED bulk

> [!WARNING]
> Spring Data MongoDB 的 `bulkOps` 和 shell 的 `bulkWrite()` 默认模式都是 ordered。如果没有写明模式，运行的就是 ORDERED。

## 自己动手重现

以下步骤未经实际运行验证，结果是根据源码做出的预期。

<details>
<summary>展开重现步骤</summary>

1. 在本地启动一个有 5 个 shard 的集群。

   ```bash
   mlaunch init --replicaset --nodes 1 --sharded 5
   ```

2. 连接 mongos，用 hashed 分片键对集合分片。
3. 在每个 shard 的 primary 上记录 `db.serverStatus().metrics.commands.update.total` 的值。
4. 以 `{ ordered: true }` 发送 1,000 条 `_id` 各不相同的 replace。
5. 再次读取每个 shard 的同一数值，把增量全部相加。

</details>

[^unverified-v44]: 尚未确认 4.4 之后 mongos 的批次规则是否相同。依据是 4.2 源码和 4.2 文档。
[^bulk]: [Bulk Write Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/bulk-write-operations.txt) 的 Ordered vs Unordered Operations 一节。
[^hashed]: [Hashed Sharding (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/hashed-sharding.txt)
[^source]: [batch_write_op.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/s/write_ops/batch_write_op.cpp) 第 263-292 行注释。
[^unverified-chunk]: 该值假设文档均匀且独立地分配到所有 shard。如果 chunk 集中在一个 shard，往返次数会减少。减少多少未作计算。
[^unverified-code]: Kotlin 示例使用 Spring Data MongoDB `BulkOperations` API 编写，但未实际运行。
