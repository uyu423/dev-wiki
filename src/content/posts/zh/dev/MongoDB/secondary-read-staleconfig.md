---
title: "即使是 MongoDB secondaryPreferred 读取，在 primary 停住的 shard 上也会被 StaleConfig 挡住"
description: "分片集群的 secondary 要经由自己 primary 的写入来获取归属清单（路由元数据）。因此在 primary 停住的 shard 上，重启后的 secondary 会以 StaleConfig 拒绝读取。"
createdAt: 2026-11-05T05:04:51.050Z
updatedAt: 2026-11-05T05:04:52.945Z
tags: ["replica-set","mongodb","orphan-document","staleconfig","read-preference","sharding"]
---

这是 MongoDB 分片集群写入路径系列的第 6 篇（最后一篇）。

> [!NOTE]
> **本文回答的问题**：用 `secondaryPreferred` 把读取引到 secondary 上，primary 停住期间查询就安全吗？先说结论：不安全。分片集群的 secondary 要经由自己 primary 的写入，才能获取记录“哪些数据属于哪个 shard”的归属清单（路由元数据）。所以在 primary 无法写入的 shard 上，重启后的 secondary 拿不到归属清单，会以 `StaleConfig` 拒绝读取。\
> **基准版本**：MongoDB 4.2（源码标签 `r4.2.12`）。最新版本未经确认。

## 背景 1：chunk 迁移与孤儿文档

分片集群把集合按 chunk（分片键区间单位）划分，放到多个 shard 上。balancer 为了平衡 shard 之间的数据量而迁移 chunk。迁移的顺序是“复制到新 shard → 移交归属 → 从旧 shard 删除”。

在最后的删除完成之前，旧 shard 上还留着归属已经移交出去的文档。这种文档称为孤儿（orphan）文档。例如，假设 `store_inventory` 集合中包含文档 X 的 chunk 从 shardA 迁移到了 shardB。各时间点的状态如下。

| 时间点 | shardA | shardB | 归属方 |
|---|---|---|---|
| 迁移前 | X | 无 | shardA |
| 复制后、删除前 | X（孤儿） | X | shardB |
| 删除后 | 无 | X | shardB |

如果在中间时间点来了一个询问所有 shard 的查询，两个 shard 上都有 X。如果各 shard 不确认归属就返回，响应中 X 会出现两次。所以 shard 在响应之前必须确认“这个文档是否归我所有”，并过滤掉孤儿文档。

## 背景 2：shard version 检查

要过滤，节点就必须持有归属清单。归属清单是记录“哪个 chunk 归哪个 shard 所有”的信息。节点把归属清单及其版本放在内存中。与 MongoDB 术语的对应关系如下。

- 归属清单：MongoDB 术语中称为路由元数据（routing metadata）。4.2 源码把 shard 节点放在内存中的归属清单称为过滤元数据（filtering metadata）。
- 归属清单的版本：shard version。

本文此后只使用归属清单这个名称。

mongos 向 shard 发送读取时，会附上自己所知道的 shard version。收到的节点把这个版本与自己的版本比对（`collection_sharding_state.cpp:201-278`）。3.6 发行说明写道，不只是 primary，secondary 也维护 chunk 元数据，从而让 secondary 读取不会返回孤儿文档。

> "Starting in 3.6, all members of a shard replica set, not just the primary, maintain the metadata regarding chunk metadata."

检查结果有三种。

| 节点的状态 | 节点的处理 |
|---|---|
| 版本与 mongos 相同 | 读取并过滤掉孤儿文档后响应 |
| 版本不同 | 拒绝。较旧的一方获取最新的归属清单 |
| 没有归属清单（UNKNOWN） | 拒绝，并去获取归属清单 |

拒绝时使用的错误是 `StaleConfig`，代码为 13388（`error_codes.err:319`）。源码把没有归属清单的状态称为 UNKNOWN，并这样定义（`collection_sharding_runtime.h:85-86`）。

> "all attempts to check for shard version match will fail with StaleConfig errors in order to trigger an update."

也就是说，`StaleConfig` 是“我的归属清单过时了或者没有，拿到新的之后再来”的信号。平时刷新会立即完成，mongos 会重试，所以应用程序看不到这个错误。

## secondary 获取新归属清单的途径

primary 和 secondary 获取归属清单的途径不同。primary 直接从 config 服务器获取。secondary 不问 config 服务器，而是经由自己的 primary。4.2 源码中的顺序如下（`shard_server_catalog_cache_loader.cpp:268-290, 428-431, 585-591`）。

1. secondary 向自己的 primary 发送 `_flushRoutingTableCacheUpdates` 命令。源码以旧名称 `forceRoutingTableRefresh` 发送这个命令。旧名称是为兼容 3.6.0 保留的别名（`flush_routing_table_cache_updates_command.cpp:60-63`）。时限为 30 秒（`Seconds{30}`）。
2. primary 从 config 服务器获取最新归属清单，写入自己的 `config.cache.*` 集合。
3. secondary 等待复制追到 primary 响应中给出的时刻（`waitUntilOpTimeForRead`）。这次写入通过复制到达后，secondary 读取本地 `config.cache.*`，填充内存中的归属清单。

secondary 的一次读取要刷新归属清单，必须先完成 primary 的一次写入及其复制。因为第 2 步是**写入**。

源码注释中没有说明 secondary 为什么不直接询问 config 服务器。本文把这种结构看作是为了让已复制的数据与归属清单保持同一时间点的设计。如果 secondary 只通过归属清单先得知了自己尚未复制到的 chunk 迁移，文档和归属清单就会对不上。通过同一条复制流获取两者，就不会出现这种错位。这种解读是从源码推导出的推论。

## primary 停住时哪些 secondary 会被挡住

归属清单在内存中。重启 `mongod` 后，内存中的归属清单从空开始（`metadata_manager.cpp:246-252`）。磁盘上的 `config.cache.*` 还在，但内存中的归属清单要在第一次刷新时才会被填充。所以重启后的节点对每个集合的第一次读取都会以 `StaleConfig` 拒绝，并刷新归属清单。

在此基础上叠加 primary 无法写入的情况。进程活着但写入停住的 primary，在本系列[第 5 篇](/zh/dev/MongoDB/primary-alive-but-stuck)中讨论过。把该 shard 的 secondary 分成三种情况比较，如下。

| secondary | 内存中的归属清单 | 读取结果 |
|---|---|---|
| 未重启，已经在读的集合 | 有 | 继续读取 |
| 未重启，第一次读的集合 | 无 | 刷新失败而拒绝 |
| 已重启 | 所有集合都没有 | 每个集合的第一次读取都因刷新失败而拒绝 |

重启后的 secondary 为了刷新而向 primary 发送命令。但 primary 写不了 `config.cache.*`。secondary 要么撞上 30 秒时限，要么在等待复制时刷新失败。归属清单一直是 UNKNOWN，所以下一次读取也走同样的路。在正常的 primary 立起来之前，这个节点连该 shard 的一个读取都处理不了。

`secondaryPreferred` 这类 readPreference 是选择读取发往哪个节点的规则。它并不决定那个节点从哪里获取归属清单。即使把读取引到 secondary，归属清单的刷新依然被 primary 的写入绑住。

## 在应用程序中看到的样子

`StaleConfig` 是在 `mongod` 与 mongos 之间往来的错误。mongos 收到这个错误后，会等待刷新再重试。所以应用程序可能看不到原样的 `StaleConfig`。在 mongos 重试期间，应用程序的请求一直在等待响应。从应用程序一侧看，可能只表现为连接超时或 socket 超时。

这种情况下要找的信号如下。

- 重启后的 secondary 的日志中留有 `forceRoutingTableRefresh` 或 `_flushRoutingTableCacheUpdates` 失败。
- mongos 日志中反复出现 `StaleConfig`(13388)。
- 沿着源码追踪，没有归属清单的节点给出的错误信息会是 `this shard no longer contains chunks for <ns>`（`collection_sharding_state.cpp`，基于源码的推论）。
- 同一 shard 中发往未重启 secondary 的读取会成功。

## 绕行方案：readConcern "available"

用 `readConcern: "available"` 读取时，节点会跳过 shard version 检查。`collection_sharding_state.cpp:210-212` 中的 invariant 确认了这个前提。即使没有归属清单，节点也会响应读取。

代价是孤儿文档。3.6 发行说明写道，secondary 的归属清单是阻挡孤儿文档的机制，`"available"` 时没有这种保护。如果处在上表的中间时间点，文档 X 可能出现两次。

```javascript
// mongos에 연결한 셸 예시
db.store_inventory.find({ "_id.productId": 1001 })
  .readPref("secondaryPreferred")
  .readConcern("available")
```

是否使用，取决于查询结果需要多精确。对于混入重复或已迁走的文档也无妨的界面（例如大致的库存显示），可以选择使用。对于支付·结算这类条数必须准确的查询，不要使用。

## 实践指南

- 在 primary 停住的 shard 上不要重启 secondary。一重启，当前能读的节点就变成了读不了的节点。
- secondary 的读取要等正常的 primary 立起来之后才能恢复。primary 重新开始写入后，secondary 的刷新会立即完成。立起正常 primary 的应对顺序见[第 4 篇](/zh/dev/MongoDB/cooperative-interrupt-killop-stepdown)。
- 在查询一侧设置较短的超时，避免在 mongos 重试期间请求堆积。
- 为查询失败准备替代路径。显示缓存的值，或缩减功能后响应。
- `readConcern: "available"` 只用于可以接受孤儿文档的查询。

> [!WARNING]
> **陷阱**：重启 secondary 是常见的“先救活再说”的措施。在这种情况下，它会把能读的 secondary 变成读不了的 secondary。重启后内存中的归属清单会被清空，而要填充这个归属清单，需要停住的 primary 进行写入。

## 动手复现

这是未经实际运行验证的步骤。下面的步骤和结果是以源码为依据的预期。

需要准备 MongoDB 4.2 二进制文件。运维人员在本地启动 1 个 config 服务器 replica set、2 个 shard（各为 3 节点 replica set）和 1 个 mongos。

1. 用 `_id` hashed 分片键对 `store_inventory` 集合分片并插入文档。
   ```javascript
   sh.enableSharding("demo")
   sh.shardCollection("demo.store_inventory", { _id: "hashed" })
   for (let p = 1; p <= 100; p++)
     for (let s = 1; s <= 20; s++)
       db.getSiblingDB("demo").store_inventory.insertOne({ _id: { productId: p, storeId: s }, qty: 10 })
   ```
2. 给 shardA 的两台 secondary 打上 tag（`{ node: "a1" }`、`{ node: "a2" }`）。在同一次 reconfig 中把两台 secondary 的 `priority` 改为 0。这个设置是为了在停住 primary 时不发生选举。
3. 选一个位于 shardA 上的文档。用 `find(...).explain()` 中的 shard 名称确认。
4. 通过 mongos 在两台 secondary 上各读一次这个文档。两个节点都会进入内存中已填充归属清单的状态。
   ```javascript
   db.store_inventory.find({ _id: { productId: 1, storeId: 1 } })
     .readPref("secondary", [{ node: "a1" }]).maxTimeMS(60000)
   ```
5. 向 shardA primary 的 PID 发送 `kill -STOP <pid>`。
6. 只重启 a1 节点，用相同的选项重新启动。
7. 把第 4 步的查询分别再发往 a1 和 a2。必须经过 mongos。如果直接连 secondary 读取，不会附带 shard version，检查本身就不会发生。
8. 用 `kill -CONT <pid>` 唤醒 primary，再次向 a1 发送查询。

预期结果如下。

| 步骤 | a1（已重启） | a2（未重启） |
|---|---|---|
| 第 7 步 | 响应迟迟不来后失败。a1 日志中留有刷新失败，mongos 日志中留有 `StaleConfig` | 立即响应 |
| 第 8 步 | 响应 | 响应 |

> [!WARNING]
> **这个复现的局限**：`SIGSTOP` 会停住整个进程。heartbeat 应答也会停住，所以 replica set 会把 primary 视为“联系不上”。而引擎陷入 livelock 的 primary 会一边应答 heartbeat，一边只是写不进去（[第 5 篇](/zh/dev/MongoDB/primary-alive-but-stuck)）。虽然用 priority 0 阻止了选举，但从 a1 寻找 primary 的阶段起就与实际情况不同了。所以第 7 步的错误可能不是 30 秒时限，而是“找不到 primary”一类的错误。这个复现用来观察只有重启过的节点会被挡住这一差异。

## 未能确认的内容

> [!WARNING]
> - 未能确认这种情况下 mongos 返回给应用程序的错误是 `StaleConfig` 还是超时类错误。“在应用程序中可能表现为超时”是一般性的说法。
> - secondary 不直接询问 config 服务器的原因，源码中没有写明。上面的说明是推论。
> - 没有另行确认未分片的集合在重启后是否走同样的路径。
> - 没有确认 4.2 之后的版本中 secondary 的刷新路径是否有变化。
> - 「动手复现」没有实际运行。

## 参考资料

- [error_codes.err:319 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/base/error_codes.err#L319): github.com
- [collection_sharding_state.cpp:201-278 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/collection_sharding_state.cpp#L201-L278): github.com
- [collection_sharding_runtime.h:85-86 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/collection_sharding_runtime.h#L85-L86): github.com
- [metadata_manager.cpp:246-252 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/metadata_manager.cpp#L246-L252): github.com
- [shard_filtering_metadata_refresh.cpp:57-100 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/shard_filtering_metadata_refresh.cpp#L57-L100): github.com
- [shard_server_catalog_cache_loader.cpp:268-290 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/shard_server_catalog_cache_loader.cpp#L268-L290): github.com
- [flush_routing_table_cache_updates_command.cpp:60-63 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/flush_routing_table_cache_updates_command.cpp#L60-L63): github.com
- [MongoDB 3.6 发行说明，Sharded Clusters（docs v4.2 分支）](https://github.com/mongodb/docs/blob/v4.2/source/release-notes/3.6.txt): github.com

## 相关文档

- [ORDERED bulk 与 hashed 分片键造成的往返次数 (1/6)](/zh/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [应用程序重试与 retryWrites、socketTimeout 与 maxTimeMS (2/6)](/zh/dev/MongoDB/retry-writes-and-app-retry): dev/MongoDB/retry-writes-and-app-retry
- [WiredTiger 快照 pause 循环 livelock (3/6)](/zh/dev/MongoDB/wiredtiger-snapshot-spin-livelock): dev/MongoDB/wiredtiger-snapshot-spin-livelock
- [killOp·maxTimeMS·stepDown·SIGTERM 都是协作式的 (4/6)](/zh/dev/MongoDB/cooperative-interrupt-killop-stepdown): dev/MongoDB/cooperative-interrupt-killop-stepdown
- [heartbeat 还活着却干不了活的 primary (5/6)](/zh/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
