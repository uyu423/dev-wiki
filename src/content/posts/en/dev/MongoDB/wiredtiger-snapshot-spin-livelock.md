---
title: "The pause loop in MongoDB WiredTiger snapshots can cause a livelock when runnable threads outnumber cores"
description: "The pause loop WiredTiger uses to build snapshots has no yield and no iteration cap. With more runnable threads than cores, a livelock can follow: all CPU in use, no work finishing."
createdAt: 2026-11-05T04:58:53.594Z
updatedAt: 2026-11-05T05:04:04.425Z
tags: ["troubleshooting","mongodb","wiredtiger","livelock","spinlock","concurrency"]
---

This is part 3/6 of the MongoDB sharded cluster write path series.

> [!NOTE]
> **Question this page covers**: MongoDB's CPU is at 100%, yet not a single write finishes. The disk is idle and it is not a deadlock. What is using the CPU?\
> **Short version**: WiredTiger builds a snapshot every time a transaction starts. If another session is in the middle of receiving a transaction ID at that moment, the thread building the snapshot waits by repeating only the x86 `pause` instruction. If the thread that was receiving the ID is pushed off the CPU, the waiting threads take over the CPUs, making it hard for that thread to come back. Everyone is busy, but no one makes progress: a livelock.\
> **Reference version**: MongoDB 4.2 (source tag `r4.2.12`, bundled WiredTiger `mongodb-4.2` branch). The WiredTiger `develop` branch was checked on 2026-11-05.

## Background: write tickets and snapshots

### Write tickets

A write ticket is the upper limit on how many operations MongoDB lets into the storage engine (WiredTiger) at the same time. Like an admission pass, only operations holding a ticket enter the engine, and the rest wait in line.

| Item | As of 4.2 |
|---|---|
| Default | 128 for writes, 128 for reads (`wiredtiger_kv_engine.cpp:474-475`) |
| Setting | `wiredTigerConcurrentWriteTransactions` |
| When acquired | When the global lock is acquired (`lock_state.cpp:262-266`) |
| Metric | `wiredTiger.concurrentTransactions.write` |

The setting and metric names carry "WiredTiger", but MongoDB is what manages them. The 4.2 official documentation also says "These settings are MongoDB-specific." The setting can be changed at runtime with `setParameter`.

Operations that take an intent-write lock (`IX`), such as insert, update, and delete, each use one write ticket.

`wiredTiger.concurrentTransactions.write` in `serverStatus` reports three values.

- `out`: the number of tickets currently in use
- `available`: the number of tickets left
- `totalTickets`: the total number of tickets

The number of operations waiting in line is seen in `globalLock.currentQueue`. In the 4.2 source, this value counts operations waiting for a ticket and operations waiting for a lock together (`lock_state.cpp:296-303`, `lock_state.cpp:341`). This value alone cannot tell the two apart.

### Snapshots

A snapshot is the list of transaction IDs that were not yet committed at the moment a transaction started. A transaction does not see values written by the transactions in this list. Read transactions also build a snapshot when they start.

The function that builds a snapshot is `__wt_txn_get_snapshot` (`txn.c:148-248`, r4.2.12). The steps are as follows.

1. Take the read lock (`txn_global->rwlock`) of the global transaction state `txn_global`.
2. Scan the state array of all sessions from beginning to end.
3. Collect the IDs of transactions in progress and put them in the snapshot.
4. Release the read lock.

If there is no write transaction in progress, steps 2-3 are skipped (source comment "For pure read-only workloads, avoid scanning."). Under a load that mixes in writes, the whole array is scanned every time.

## The pause loop: how a snapshot waits for ID allocation

A write transaction receives its ID without a lock (`txn.i:912-918`).

1. It raises the `is_allocating` flag in its own session state.
2. It atomically increments the global counter by 1.
3. It publishes the received ID to the session state.
4. It lowers the `is_allocating` flag.

While scanning the array, the thread building a snapshot waits in place when it finds a session with `is_allocating` raised. Below is an excerpt from `src/third_party/wiredtiger/src/txn/txn.c` (r4.2.12).

```c
    /* We're going to scan the table: wait for the lock. */
    __wt_readlock(session, &txn_global->rwlock);
    …
    for (i = 0, s = txn_global->states; i < session_cnt; i++, s++) {
        …
        while (s != txn_state && (id = s->id) != WT_TXN_NONE && WT_TXNID_LE(prev_oldest_id, id) &&
          WT_TXNID_LT(id, current_id)) {
            /*
             * If the transaction is still allocating its ID, then we spin here until it gets its
             * valid ID.
             */
            WT_READ_BARRIER();
            if (!s->is_allocating) {
                …
                if (id == s->id) {
                    txn->snapshot[n++] = id;
                    …
                    break;
                }
            }
            WT_PAUSE();
        }
    }
```

On x86, `WT_PAUSE()` is a single `pause` instruction (`gcc.h:160`).

```c
#define WT_PAUSE() __asm__ volatile("pause\n" ::: "memory")
```

This loop has no yield (a call that gives the CPU back to the operating system), no sleep, and no cap on the number of iterations. So the waiting thread keeps holding the CPU and repeating `pause` until the operating system forcibly takes it off. `__txn_oldest_scan`, which computes the oldest transaction ID, has the same loop (`txn.c:278-299`).

### Compared with the code that waits for the rwlock

Even within WiredTiger, the code that waits for the rwlock itself gives up the CPU in stages (`mtx_rw.c:244-253`).

| What it waits for | Stage 1 | Stage 2 | Stage 3 |
|---|---|---|---|
| Acquiring the rwlock | `pause` 1,000 times | yield 200 times | Repeated condition variable waits (up to 10ms) |
| Another session's ID allocation | `pause` repeated forever | None | None |

## The sequence that leads to a livelock

ID allocation takes only a few instructions. Normally, the thread building a snapshot also leaves the loop after a few `pause`s. When there are more runnable threads (threads in the runnable state waiting for their turn on a CPU) than cores, the following sequence can occur.

1. Write thread A, holding a ticket, raises `is_allocating`.
2. At that moment, the operating system takes A off the CPU.
3. Other threads B, C, D… start transactions and build snapshots. While scanning the array, they stop at A's session and spin in the `pause` loop.
4. B, C, D… do not give up the CPU. The cores fill up with these threads.
5. A must get a CPU again to lower `is_allocating`. But the threads occupying the cores are all waiting for A.
6. Operations inside the engine do not finish, so tickets do not come back. New requests pile up in the ticket line.

When A gets a CPU again, the livelock is released. But if steps 4-5 repeat, a state with near-zero throughput can last a long time.

This sequence was written down by the author of WiredTiger issue WT-8670. The original is a **hypothesis** that starts with "My understanding is that".

> "if an allocating thread gets scheduled out, it could take a long time for it to resume execution because all threads creating a snapshot will be spinning on that loop"

The measurement in the same issue is a throughput loss of about 4%. The comparison is against serializing snapshot creation with a mutex. The conditions were YCSB 50read50update, 32 threads, 16 CPUs. Under these conditions throughput did not collapse. No public data was found that measures whether the sequence above leads to a throughput collapse when threads far outnumber cores.

## Deadlock vs. livelock

| Aspect | Deadlock | The livelock on this page |
|---|---|---|
| How it waits | Asleep, waiting for the other side's lock | Awake, waiting in a `pause` loop |
| CPU | Barely used | All cores used |
| Lock cycle | Present | None (what it waits for is the `is_allocating` flag) |
| Condition for release | One side must be forcibly cut off | Released when the displaced thread gets a CPU again |

If the CPU is at 100% but no circular lock wait is visible, suspect this livelock.

## Signals seen in operation

Below are general tendencies derived from the mechanism. No numeric thresholds are set.

- **CPU user is close to 100% while iowait is close to 0.** `pause` is a user-space instruction that does not wait on disk.
- **Context switches drop sharply.** The `pause` loop makes no system calls, so it never gives up the CPU on its own. If it were an rwlock wait, context switches should have increased because of the yields and condition variable waits.
- **The number of runnable threads tracks the number of tickets in use.** Almost every thread holding a ticket spins in the `pause` loop and stays runnable. Look at the `r` column of `vmstat` side by side with `concurrentTransactions.write.out`.
- **Write throughput collapses.** Operations inside the engine cannot get past the snapshot step.
- **Ticket exhaustion and a rise in `currentQueue` can come later than CPU saturation.** That is because unfinished operations are holding tickets.

When interpreting, keep two things in mind together.

- **These signals are indirect indicators.** To confirm, you need to look at thread stacks. Use `perf` or `pstack` to check whether many threads are in `__wt_txn_get_snapshot`.
- **The `txn global` lock wait metric can rise too.** The thread building a snapshot spins in the `pause` loop while holding the `txn_global->rwlock` read lock. The side updating the oldest ID waits for the write lock on the same rwlock (`txn.c:392-396`). Do not conclude from this metric alone that rwlock contention is the cause.

## MongoDB 7.0 dynamic concurrency and fix status

From MongoDB 7.0, the number of tickets is no longer fixed; it is adjusted by watching throughput. The algorithm is `throughputProbing`, the default of `storageEngineConcurrencyAdjustmentAlgorithm`. The upper limit is 128. The official documentation states its purpose as "to optimize database throughput during overload".

No official statement or measurement was found saying this feature reduces the livelock on this page. With fewer tickets, fewer threads build snapshots at the same time, so the chance of a livelock may go down. This is an inference.

As of 2026-11-05, the fix status of the `pause` loop was as follows.

- WT-9074 "Reconsider spinlocks in transaction ID allocation path" is In Code Review. It has no fixVersion.
- The fix PR wiredtiger/wiredtiger#14958 is open and not merged. WT-18936 describes this PR as putting an upper bound on the snapshot's wait time.
- The same loop that waits for `is_allocating` is still in `src/txn/txn.c` on the WiredTiger `develop` branch.

Support for MongoDB 4.2 ended on 2023-04-30 (EOL).

## Practical guidelines

- [ ] Reduce the number of concurrent writers and their bursts. Look at the number of consumers and workers and the number of concurrently running batches together with the core count.
- [ ] Compare the number of tickets and threads with the core count. On a node with few cores, the 4.2 default of 128 write tickets can create far more runnable threads than cores.
- [ ] Set alerts on the signals above. Bundle the combination "high CPU + low iowait + sharp drop in context switches" into a single alert.
- [ ] If you suspect it, use `perf top -p <mongod pid>` to see the share of `__wt_txn_get_snapshot`.
- [ ] If a node has already stalled, follow the response order in [killOp and stepDown are cooperative (4/6)](/en/dev/MongoDB/cooperative-interrupt-killop-stepdown).

## Pitfalls

> [!WARNING]
> **Do not conclude that ticket exhaustion is the cause.** Ticket exhaustion can be a result that follows CPU saturation. Simply adding tickets can increase the number of threads spinning in the `pause` loop and make things worse (inference).\
> **`maxTimeMS` and `killOp` cannot stop a thread inside the `pause` loop.** Both work only when the operation checks for itself whether to stop, and this loop has no such check ([part 4/6](/en/dev/MongoDB/cooperative-interrupt-killop-stepdown)).\
> **A failover may not happen.** Heartbeats do not go through the engine ([part 5/6](/en/dev/MongoDB/primary-alive-but-stuck)).

## Reproduce it yourself

This procedure was not verified by running it. The results below are expectations derived from the source.

1. Start a single MongoDB 4.2-series `mongod` on a VM with few cores (e.g., 2-4 vCPU, example value).
2. Use YCSB to apply far more concurrent writes than there are cores (e.g., 256 threads, example value).

   ```bash
   ./bin/ycsb load mongodb -s -P workloads/workloada -p mongodb.url=mongodb://<host>:27017/ycsb
   ./bin/ycsb run  mongodb -s -P workloads/workloada -p mongodb.url=mongodb://<host>:27017/ycsb -threads 256
   ```

3. In another terminal, look at hotspots with `sudo perf top -p $(pgrep -x mongod)`.
4. In yet another terminal, run `vmstat 1` and watch the `r` (runnable) and `cs` (context switch) columns.
5. For comparison, lower `wiredTigerConcurrentWriteTransactions` to around the core count (`setParameter`) and apply the same load again.

The expected results are as follows.

- Under the load in step 2, `__wt_txn_get_snapshot` shows up near the top of `perf top`.
- In `vmstat`, `r` is much larger than the core count and `wa` is close to 0. `cs` drops below its level at the start of the load.
- In step 5, the share of `__wt_txn_get_snapshot` and `r` go down.

As in the WT-8670 measurement, the loss may stay at a few percent without reaching a livelock.

## Not confirmed

> [!WARNING]
> - Public measurements of how many times more threads than cores it takes for this loop to cause a throughput collapse
> - Whether MongoDB 7.0 `throughputProbing` actually reduces this livelock
> - The corresponding code in the WiredTiger bundled with the MongoDB 7.0 and 8.0 releases. This page checked only 4.2.12 and WiredTiger `develop`
> - The actual symbol name seen in `perf`. If the compiler inlines `__wt_txn_get_snapshot`, it may show up under a different function name

## References

- [txn.c snapshot creation (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/txn/txn.c): github.com
- [txn.i ID allocation (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/include/txn.i): github.com
- [gcc.h WT_PAUSE (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/include/gcc.h): github.com
- [mtx_rw.c rwlock wait (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/support/mtx_rw.c): github.com
- [wiredtiger_kv_engine.cpp ticket defaults (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/storage/wiredtiger/wiredtiger_kv_engine.cpp): github.com
- [lock_state.cpp ticket acquisition (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/concurrency/lock_state.cpp): github.com
- [MongoDB 4.2 parameters documentation source](https://github.com/mongodb/docs/blob/v4.2/source/reference/parameters.txt): github.com
- [MongoDB 4.2 serverStatus documentation source](https://github.com/mongodb/docs/blob/v4.2/source/reference/command/serverStatus.txt): github.com
- [MongoDB 7.0 dynamic concurrency documentation source](https://github.com/mongodb/docs/blob/v7.0/source/includes/7.0-concurrent-transactions.rst): github.com
- [WT-8670](https://jira.mongodb.org/browse/WT-8670): jira.mongodb.org
- [WT-9074](https://jira.mongodb.org/browse/WT-9074): jira.mongodb.org
- [WT-18936](https://jira.mongodb.org/browse/WT-18936): jira.mongodb.org
- [wiredtiger PR #14958](https://github.com/wiredtiger/wiredtiger/pull/14958): github.com
- [WiredTiger develop txn.c](https://github.com/wiredtiger/wiredtiger/blob/develop/src/txn/txn.c): github.com
- [MongoDB product lifecycle](https://www.mongodb.com/legal/support-policy/lifecycles): mongodb.com

## Related documents

- [Round trips created by ORDERED bulk and a hashed shard key (1/6)](/en/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [Application retries and retryWrites (2/6)](/en/dev/MongoDB/retry-writes-and-app-retry): dev/MongoDB/retry-writes-and-app-retry
- [killOp and stepDown are cooperative (4/6)](/en/dev/MongoDB/cooperative-interrupt-killop-stepdown): dev/MongoDB/cooperative-interrupt-killop-stepdown
- [A primary that is alive but cannot work (5/6)](/en/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
- [secondaryPreferred and StaleConfig (6/6)](/en/dev/MongoDB/secondary-read-staleconfig): dev/MongoDB/secondary-read-staleconfig
