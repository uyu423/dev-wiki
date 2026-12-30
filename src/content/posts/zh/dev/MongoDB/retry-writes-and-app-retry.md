---
title: "MongoDB 写入路径 2：成倍叠加的写入重试"
description: "应用程序重试与驱动的 retryWrites 相互叠乘，而 socketTimeoutMS 只让客户端停止等待，因此服务器上会出现与应用执行次数相同的重叠写入副本。"
createdAt: 2026-11-05T04:57:23.889Z
updatedAt: 2026-11-05T05:04:54.037Z
tags: ["java-driver","retryable-writes","socket-timeout","maxtimems","spring-kafka","mongodb"]
series: { id: mongodb-ops, order: 2 }
---

这是 MongoDB 分片集群写入路径系列的第 2/6 篇。

> [!NOTE]
> **本文回答的问题**：发生 socket 超时的写入会在服务器上停下吗？驱动的 retryWrites 与应用程序的重试同时开启时，一次写入会到达服务器几次？服务器上同时运行几份？maxTimeMS 能在多大程度上阻止这种重叠？\
> **基准版本**：MongoDB 4.2（源码 `r4.2.12` 标签，4.2 官方文档），MongoDB Java 驱动 `r5.4.0`，retryable writes·driver sessions 规范（2026-11-05 获取的版本）。最新服务器版本的行为未经确认。

## 摘要

写入重试在两层分别发生。驱动在出现网络错误时，按 retryable writes 规则把同一写入再发送一次。应用程序（例如 Spring Kafka 消费者）收到驱动最终抛出的异常后，会从头重新执行写入。两者的次数相乘。

`socketTimeoutMS` 是客户端等待响应直到放弃的时间。服务器并不知道这个超时。在 MongoDB 4.2 中，即使客户端连接断开，insert·update·delete·findAndModify 仍会在服务器上继续运行。

驱动的重发会带上与原请求相同的会话 id（`lsid`）和事务编号（`txnNumber`）。服务器把两者视为同一写入，只执行一次。应用程序重试则是带着新会话或新编号的新写入。本文把同一写入在服务器引擎中被分别执行的情况称为副本。发往服务器的发送次数最多是应用程序执行次数的两倍。重叠运行的副本最多等于应用程序执行次数。

## 背景知识

### socketTimeoutMS 与 maxTimeMS 由不同的一方计时

两者都是时间限制，但掌握时钟的一方不同。

| 项目 | `socketTimeoutMS` | `maxTimeMS` |
|---|---|---|
| 掌握时钟的一方 | 客户端（驱动） | 服务器 |
| 时间到了时 | 驱动放弃读取 socket 并抛出异常 | 服务器在下一个中断检查点停止操作 |
| 服务器上的操作 | 不知情，继续运行 | 以 `MaxTimeMSExpired` 错误结束 |
| 设置位置 | 连接字符串、`MongoClientSettings` | 每个命令附带的参数 |

4.2 文档 "Terminate Running Operations" 这样说明 `maxTimeMS`。

> When the operation reaches the specified time limit, MongoDB interrupts the operation at the next interrupt point.

interrupt point（中断检查点）是操作自行确认“是否有让我停下的标记”的代码位置。操作只有走到这个位置才会停下。这种方式称为协作式中断。[第 4/6 篇](/zh/dev/MongoDB/cooperative-interrupt-killop-stepdown)会详细讨论。

服务器不论命令种类，都会读取通用参数 `maxTimeMS` 并为操作设定截止时刻（`src/mongo/db/service_entry_point_common.cpp:817-830 (r4.2.12)`）。所以给 insert 命令加上 `maxTimeMS` 也会生效。

### 客户端断开后写入仍在服务器上继续运行

从 MongoDB 4.2 起，部分命令在客户端断开时会收到终止标记（与 `killOp` 相同的标记）。4.2 发行说明 "Client Disconnection" 一节列出了 10 个命令，包括 `find`、`aggregate`（不含 `$out`·`$merge` 时）、`count`、`distinct` 这类读取命令，以及认证·列表查询命令。

`insert`·`update`·`delete`·`findAndModify` 不在列表中。在源码中，调用断开时设置终止标记的函数 `handleMarkKillOnClientDisconnect` 的也只有上述读取命令的文件。写命令文件 `write_commands.cpp` 不调用这个函数。

收到终止标记的读取也是以协作方式停止。如果操作走不到中断检查点，读取同样会继续运行。

### retryWrites：驱动把同一写入再发送一次

官方文档 "Retryable Writes" 的第一句话界定了 retryable writes 的范围。

> Retryable writes let drivers retry specific write operations once after network errors or if they cannot find a healthy primary in the replica set or sharded cluster.

与 MongoDB 4.2 及以上兼容的驱动默认开启此功能。要关闭，在连接字符串中加入 `retryWrites=false`。重试对象是只修改一个文档的写入。

| 分类 | 例子 |
|---|---|
| 会重试 | `insertOne`、`insertMany`、`updateOne`、`replaceOne`、`deleteOne`、`findOneAndUpdate` 等 |
| 会重试 | 只包含上述单文档写入的 `bulkWrite`（ordered·unordered 均可） |
| 不重试 | `updateMany`、`deleteMany`，以及包含任一 `multi: true` update 或 `limit: 0` delete 的 bulk |
| 不重试 | write concern 为 `{w: 0}` 的写入 |

socket 读取超时也属于重试对象错误。在 Java 驱动 `r5.4.0` 中，`MongoSocketReadTimeoutException` 继承自 `MongoSocketException`。`CommandOperationHelper.isRetryableException` 在遇到 `MongoSocketException` 时返回 `true`。retryable writes 规范也规定要给网络错误加上 `RetryableWriteError` 标签。

## 两层重试

### 驱动重发带有与原请求相同的事务 ID

retryable writes 规范这样规定重发规则。

> When retrying a write command, drivers MUST resend the command with the same transaction ID.

事务 ID 是 `lsid`（服务器会话 id）与 `txnNumber`（在该会话内递增的编号）的组合。mongod 收到带 `txnNumber` 的请求时，会先 check out 该会话。check out 是指把会话锁定为只供一个操作使用。`service_entry_point_common.cpp:397-399 (r4.2.12)` 的注释写道 "only requests with a transaction number will check out the session"。

原请求与重发争用同一个会话，因此结果只有两种。

- 如果原请求已经结束，服务器把保存的结果返回给重发。写入不会再次发生。
- 如果原请求仍在运行，重发会一直等到会话空出来。driver sessions 规范写道 "The server will block the retry attempt until the initial attempt completes"。

无论哪种，实际执行写入的副本只有一个。重发会到达服务器，但不会制造额外的工作。

### 应用程序重试是新写入

如果驱动的重发也失败，异常会上抛到应用程序。应用程序再次执行同一写入时，驱动把它当作第一次见到的写入处理。

- 发生网络错误的服务器会话会被标记为 dirty，归还到池时被丢弃（driver sessions 规范）。下一次写入会拿到不同的 `lsid`。
- 即使使用同一会话，`txnNumber` 也会递增。

所以如果原操作仍在运行，两个操作会在服务器引擎中并行运行。

例如，Spring Kafka 的 `DefaultErrorHandler(FixedBackOff(0L, 3L))` 以间隔 0 重试 3 次。最初 1 次加上 3 次重试，一条记录执行 4 次。不做任何设置的 `DefaultErrorHandler` 默认值是 `FixedBackOff(0L, 9)`，一条记录执行 10 次。

### 两层对比

| 项目 | 驱动 retryWrites | 应用程序重试（以 Spring Kafka 为例） |
|---|---|---|
| 设置 | `retryWrites=true`（4.2 兼容驱动的默认值） | `DefaultErrorHandler` 的 `BackOff` |
| 何时 | 网络错误、找不到 primary 时 | 监听器抛出异常时 |
| 几次 | 再 1 次（不使用 `timeoutMS` 时） | 按设置的重试次数 |
| 重新执行什么 | 失败的那一个命令（bulk 时为该 batch） | 整个监听器处理 |
| 间隔 | 重新选定服务器后立即 | 由 `BackOff` 决定的等待 |
| 在服务器看来 | 相同的 `lsid`·`txnNumber`，同一写入 | 新的 `lsid` 或新的 `txnNumber`，新写入 |

## 一个 bulk 在 4 分钟内留下的副本

下面是虚构的示例，数字也是用于说明的值。

- Kafka 消费者接收商品变更消息，向 `store_inventory` 集合发送 bulk 写入。
- 驱动的 `socketTimeoutMS` 为 30 秒，`retryWrites` 为默认值（开启）。
- 应用程序使用 `DefaultErrorHandler(FixedBackOff(0L, 3L))`，全部失败后把记录发往 DLQ（dead letter 主题）。
- 假设服务器端的操作因某种原因无法结束。引擎停住的例子见[第 3/6 篇](/zh/dev/MongoDB/wiredtiger-snapshot-spin-livelock)。

| 时刻 | 客户端 | 服务器（假设） |
|---|---|---|
| 0 秒 | 应用程序第 1 次执行。发送 bulk（会话 A，编号 1） | 副本 1 开始运行 |
| 30 秒 | socket 超时。驱动重发同一 bulk（A, 1） | 重发等待会话 A。副本 1 个 |
| 60 秒 | 重发也超时。异常上抛到应用程序。应用程序第 2 次执行（B, 1） | 副本 2 开始运行。副本 1 也继续运行 |
| 90 秒 | 驱动重发（B, 1） | 等待会话 B。副本 2 个 |
| 120 秒 | 应用程序第 3 次执行（C, 1） | 副本 3 个 |
| 180 秒 | 应用程序第 4 次执行（D, 1） | 副本 4 个 |
| 240 秒 | 第 4 次执行的重发也超时。重试耗尽。发往 DLQ | 4 个副本仍在运行 |

在应用程序放弃该记录的 240 秒时刻，服务器上残留着同一 bulk 的 4 个副本和 4 个等待会话的重发。服务器操作一旦恢复，4 个副本都会被执行。

### 两个数字分开计算

```text
서버로 간 전송 최대          = 애플리케이션 실행 수 × 2
엔진에서 겹쳐 도는 사본 최대 = 애플리케이션 실행 수
```

上例中应用程序执行次数为 4。发送最多 8 次，副本最多 4 个。如果是默认值 `FixedBackOff(0L, 9)`，则发送 20 次、副本 10 个。

以下两种情况重试会减少，达不到最大值。

- 服务器操作在 socket 超时之内结束时，不会发生重试。
- 原请求在重发的超时之内结束时，重发拿到其结果并成功，应用程序重试也不会发生。

这个计算针对的是一条记录。如果多个消费者陷入同样的情况，副本数会再乘以消费者数。

## maxTimeMS 能做的和不能做的

把 `maxTimeMS` 设得比 socket 超时短，服务器就会在客户端放弃之前先停止操作并返回 `MaxTimeMSExpired`。这个错误不是网络错误，所以驱动不会重发。重试重叠也相应减少。

`MaxTimeMSExpired`（代码 50）不属于重试对象，依据有三点。

- retryable writes 规范中面向 4.4 之前服务器的可重试错误码表里没有 50。表中的 `ExceededTimeLimit`（262）是另一个代码。
- 4.4 及以上服务器只给 `RetriableError` 类别的错误加 `RetryableWriteError` 标签（`src/mongo/db/error_labels.cpp`，`r4.4.0`）。在同一标签的 `error_codes.yml` 中，`MaxTimeMSExpired` 的类别是 `Interruption` 和 `ExceededTimeLimitError`。
- Java 驱动 `r5.4.0` 的 `RETRYABLE_ERROR_CODES` 列表中没有 50。

`maxTimeMS` 还会清理排队的操作。MongoDB 用 ticket（入场券）限制同时进入引擎的写入数。等待 ticket 或全局锁的过程是可中断的，所以截止时间一过，等待中的操作就会退出。

在引擎内部走不到中断检查点的操作，`maxTimeMS` 也无法切断。[第 3/6 篇](/zh/dev/MongoDB/wiredtiger-snapshot-spin-livelock)中的 WiredTiger 循环就是一例。这时服务器守不住截止时间，于是 socket 超时先发生，上面的乘法照样成立。

在 Spring Data MongoDB 中，只有查询可以用 `Query.maxTime(Duration)` 指定 `maxTimeMS`。`BulkOperations` 没有可传递的选项。Spring Data MongoDB 4.4.0 的 `BulkOperations` 和 `DefaultBulkOperations` 源码中一次也没有出现 `maxTime`。

Java 驱动的 CSOT（Client-Side Operation Timeout，`timeoutMS`）是把服务器执行也一并约束在内的时间限制。官方文档写道，设置 `timeoutMS` 后写入可以重试多次。此时上面的两倍计算不成立。

## 运维中可见的信号

- 应用程序日志中的 socket 超时异常数是发往服务器的发送次数的一半。驱动重发之前的第一次失败不会上抛到应用程序。
- 在服务器 `currentOp` 中，针对同一集合的写入比应用程序执行次数还多。按 `lsid` 和 `txnNumber` 分组，组数就是副本数。
- 发往 DLQ 的记录的写入后来已经反映在服务器上。应用程序放弃了，但服务器副本一直运行到了最后。

## 实践指南

1. 应用程序重试之间留出间隔。间隔为 0 的 `FixedBackOff` 会立即叠加副本。用 `ExponentialBackOffWithMaxRetries` 拉长间隔，消费者多时再加上抖动（随机扰动）。即使留了间隔，只要服务器停住，副本仍会累积。间隔能减缓累积速度，并为服务器争取恢复时间。
2. 把 `maxTimeMS` 设得比 socket 超时短。例如 `maxTimeMS` 20 秒，`socketTimeoutMS` 30 秒。服务器先停止，就不会产生驱动重发。
3. 让重试等待与处理时间之和不超过 `max.poll.interval.ms`（Kafka 默认值 300000ms）。超过时消费者会离开消费组，[偏移量提交会失败（韩语）](/ko/dev/Kafka/kafka-consumer-group-offset-commit-error-reasons-and-solutions)。Spring Kafka 默认的 BackOffHandler 在等待期间会让消费者线程休眠。留足余量的基准式如下。
   ```text
   max.poll.records × (한 번 실행 최대 시간 × 실행 수 + 대기 합) < max.poll.interval.ms
   ```
   单次执行最长时间按 socket 超时 × 2 估算。以上面的示例来说，一条记录执行 4 次要花 240 秒。
4. 确认重试后结果是否不变（幂等性）。用同一 `_id` 做 upsert 的写入，重叠多少次结果都一样。由驱动每次新生成 `_id` 的 insert，每次应用程序重试都会多出一个文档。
5. 单独审视多文档写入。`updateMany`·`deleteMany` 不会被 retryWrites 重发。失败时无法知道是否只反映了一部分，因此要另行判断应用程序重试是否安全。
6. 把重试也无济于事的异常排除在应用程序重试之外。在 Spring Kafka 中用 `DefaultErrorHandler.addNotRetryableExceptions(...)` 指定。

## 陷阱

> [!WARNING]
> - **不要把 socket 超时理解为取消。** 客户端放弃的写入仍在服务器上继续运行。
> - **关闭 retryWrites 并不能消除重叠。** 服务器副本数由应用程序执行次数决定。关闭 retryWrites 只会让发往服务器的发送次数减半。
> - **retryWrites 保护不了 `deleteMany`。** 发生网络错误时，驱动不重发而直接抛出异常，删除了多少条无从得知。
> - **不要把 `maxTimeMS` 当作万能截止时间。** 走不到中断检查点的引擎内部操作，过了截止时间也会继续运行。

## 动手复现

这是未经实际运行验证的步骤。下面的结果是阅读源码和规范后得出的预期。

需要准备两样东西。

- 测试用 replica set。retryable writes 在 standalone 上不起作用。
- 用 `--setParameter enableTestCommands=1` 启动 mongod。在 4.2.12 中，`configureFailPoint` 被注册为测试命令（`src/mongo/db/commands/fail_point_cmd.cpp` 中的 `MONGO_REGISTER_TEST_COMMAND`）。

步骤如下。

1. 在管理员 shell 中设置 `failCommand` fail point，把 `appName` 为 `retry-lab` 的连接的 `insert` 每次阻塞 60 秒。
   ```js
   db.adminCommand({
     configureFailPoint: "failCommand",
     mode: { times: 8 },
     data: { failCommands: ["insert"], blockConnection: true,
             blockTimeMS: 60000, appName: "retry-lab" }
   })
   ```
2. 用连接字符串选项 `socketTimeoutMS=5000&retryWrites=true&appName=retry-lab` 连接另一个 shell。
3. 在那个 shell 中运行模拟应用程序重试的循环。不指定 `_id`。
   ```js
   for (let i = 1; i <= 4; i++) {
     try { db.retry_lab.insertOne({ productId: 1, storeId: 7, attempt: i }); break; }
     catch (e) { print(`attempt ${i}: ${e.name}`); }
   }
   ```
4. 循环开始后 35~40 秒之间，在管理员 shell 中把正在运行的 insert 按会话和编号分组。
   ```js
   db.getSiblingDB("admin").aggregate([
     { $currentOp: { allUsers: true } },
     { $match: { "command.insert": "retry_lab" } },
     { $group: { _id: { lsid: "$command.lsid.id", txn: "$command.txnNumber" },
                 n: { $sum: 1 } } }
   ])
   ```
5. 等待约 2 分钟后，用 `db.retry_lab.countDocuments({ productId: 1 })` 统计文档数。

如果 shell 的驱动在 socket 超时后会重发，预期结果如下。

- 第 3 步中从 `attempt 1` 到 `attempt 4` 大约每 10 秒输出一条。一次执行耗用原始发送 5 秒和重发 5 秒。
- 第 4 步中可以看到 4 组，每组 `n` 为 2。fail point 在 `service_entry_point_common.cpp:715` 阻塞命令。会话 check out 发生在更靠后的第 912 行 `runCommandImpl` 调用内部。所以在这个实验中，重发也不会等待会话，而是与原请求一起被 fail point 阻塞。
- 第 5 步结果为 4。应用程序的 4 次执行以各不相同的 `_id` 写入。驱动的 4 次重发不会增加文档。

## 未能确认的内容

> [!WARNING]
> - **会话等待的服务器源码**：重发会等到原请求结束这一说法，依据的是 driver sessions 规范。没有与 4.2 服务器的 `session_catalog.cpp` 直接对照。
> - **分片集群路径**：mongos 把 `lsid` 和 `txnNumber` 传给 shard、shard 的 mongod 再 check out 会话的路径，没有沿源码追踪。本文对服务器行为的描述以 mongod 为准。
> - **CSOT 的适用范围**：Java 驱动 `timeoutMS` 的引入版本、对 bulk 写入的适用范围，以及此时最多重试几次，均未确认。
> - **抖动支持**：Spring 的 `ExponentialBackOff` 系列是否支持抖动，没有按版本确认。
> - **复现步骤中的驱动**：mongosh 使用的 Node.js 驱动在 socket 超时后是否重发写入，没有用该驱动的源码确认。如果不重发，第 4 步的 `n` 为 1。
> - **`$currentOp` 字段位置**：`lsid` 和 `txnNumber` 是否原样出现在 `command` 文档中，没有通过实际运行确认。
> - **最新服务器版本**：4.2 之后断开时收到终止标记的命令列表是否有变化，未经确认。4.2 是已结束支持的版本。

## 参考资料

- [Retryable Writes](https://www.mongodb.com/docs/manual/core/retryable-writes/): mongodb.com
- [Retryable Writes 规范](https://github.com/mongodb/specifications/blob/master/source/retryable-writes/retryable-writes.md): github.com
- [Driver Sessions 规范](https://github.com/mongodb/specifications/blob/master/source/sessions/driver-sessions.md): github.com
- [Terminate Running Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/tutorial/terminate-running-operations.txt): github.com
- [Release Notes for MongoDB 4.2, Client Disconnection](https://github.com/mongodb/docs/blob/v4.2/source/release-notes/4.2.txt): github.com
- [src/mongo/db/service_entry_point_common.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/service_entry_point_common.cpp): github.com
- [src/mongo/db/commands.cpp, failCommand (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/commands.cpp): github.com
- [src/mongo/db/commands/fail_point_cmd.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/commands/fail_point_cmd.cpp): github.com
- [src/mongo/db/concurrency/lock_state.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/concurrency/lock_state.cpp): github.com
- [src/mongo/db/error_labels.cpp (r4.4.0)](https://github.com/mongodb/mongo/blob/r4.4.0/src/mongo/db/error_labels.cpp): github.com
- [src/mongo/base/error_codes.yml (r4.4.0)](https://github.com/mongodb/mongo/blob/r4.4.0/src/mongo/base/error_codes.yml): github.com
- [CommandOperationHelper.java (mongo-java-driver r5.4.0)](https://github.com/mongodb/mongo-java-driver/blob/r5.4.0/driver-core/src/main/com/mongodb/internal/operation/CommandOperationHelper.java): github.com
- [MongoSocketReadTimeoutException.java (mongo-java-driver r5.4.0)](https://github.com/mongodb/mongo-java-driver/blob/r5.4.0/driver-core/src/main/com/mongodb/MongoSocketReadTimeoutException.java): github.com
- [Spring for Apache Kafka, Handling Exceptions (v3.3.0)](https://github.com/spring-projects/spring-kafka/blob/v3.3.0/spring-kafka-docs/src/main/antora/modules/ROOT/pages/kafka/annotation-error-handling.adoc): github.com
- [Spring Data MongoDB BulkOperations.java (4.4.0)](https://github.com/spring-projects/spring-data-mongodb/blob/4.4.0/spring-data-mongodb/src/main/java/org/springframework/data/mongodb/core/BulkOperations.java): github.com
- [Kafka Consumer Configs, max.poll.interval.ms](https://kafka.apache.org/documentation/#consumerconfigs_max.poll.interval.ms): kafka.apache.org

## 相关文档

- [ORDERED bulk + hashed 分片键会产生约 n(1−1/S) 次往返](/zh/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [WiredTiger 快照 pause 循环 livelock](/zh/dev/MongoDB/wiredtiger-snapshot-spin-livelock): dev/MongoDB/wiredtiger-snapshot-spin-livelock
- [killOp·maxTimeMS·stepDown·SIGTERM 都是协作式的](/zh/dev/MongoDB/cooperative-interrupt-killop-stepdown): dev/MongoDB/cooperative-interrupt-killop-stepdown
- [heartbeat 还活着却干不了活的 primary](/zh/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
- [即使是 secondaryPreferred 读取，在 primary 停住的 shard 上也会被 StaleConfig 挡住](/zh/dev/MongoDB/secondary-read-staleconfig): dev/MongoDB/secondary-read-staleconfig
- [Kafka 消费者组出现 "Offset commit cannot be completed" 错误的原因与解决方法（韩语）](/ko/dev/Kafka/kafka-consumer-group-offset-commit-error-reasons-and-solutions): dev/Kafka/kafka-consumer-group-offset-commit-error-reasons-and-solutions
- [用 Kotlin Flow retryWhen 实现尝试次数有保证的重试](/zh/dev/Kotlin/Coroutine/flow-retrywhen-bounded-retry): dev/Kotlin/Coroutine/flow-retrywhen-bounded-retry
