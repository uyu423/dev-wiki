---
title: "MongoDB WiredTiger スナップショットの pause ループは、実行待ちスレッドがコアより多いと livelock を起こしうる"
description: "WiredTiger がスナップショットを作るときに使う pause ループには、yield も反復回数の上限もない。そのため実行待ちスレッドがコアより多いと、CPU を使い切りながら何の操作も終えられない livelock が起きうる。"
createdAt: 2026-11-05T04:59:46.864Z
updatedAt: 2026-11-05T05:05:43.321Z
tags: ["troubleshooting","concurrency","spinlock","livelock","wiredtiger","mongodb"]
---

MongoDB シャードクラスタの書き込み経路シリーズの第3/6回である。

> [!NOTE]
> **この記事が答える問い**: MongoDB の CPU は100%なのに、書き込みが1つも終わらない。ディスクも暇で、デッドロックでもない。何が CPU を使っているのか？\
> **短い答え**: WiredTiger はトランザクションを開始するたびにスナップショットを作る。このとき別のセッションがトランザクション ID を受け取っている最中なら、スナップショットを作るスレッドは x86 の `pause` 命令だけを繰り返して待つ。ID を受け取っていたスレッドが CPU から追い出されると、待っているスレッドたちが CPU を占有するので、そのスレッドは戻りにくくなる。全員が忙しいのに誰も前に進めない livelock である。\
> **基準バージョン**: MongoDB 4.2（ソースタグ `r4.2.12`、同梱 WiredTiger の `mongodb-4.2` ブランチ）。WiredTiger の `develop` ブランチは 2026-11-05 に確認した。

## 背景知識: write ticket とスナップショット

### write ticket

write ticket は、MongoDB がストレージエンジン（WiredTiger）に同時に入れる操作数の上限である。入場券のように券を受け取った操作だけがエンジンの中に入り、残りは列に並ぶ。

| 項目 | 4.2 基準 |
|---|---|
| デフォルト値 | 書き込み 128、読み取り 128（`wiredtiger_kv_engine.cpp:474-475`） |
| 設定 | `wiredTigerConcurrentWriteTransactions` |
| 受け取るタイミング | グローバルロック取得時（`lock_state.cpp:262-266`） |
| 指標 | `wiredTiger.concurrentTransactions.write` |

設定と指標の名前に WiredTiger が付いているが、管理しているのは MongoDB である。4.2 公式ドキュメントも "These settings are MongoDB-specific." と記している。設定は実行中に `setParameter` で変えられる。

insert・update・delete のように書き込みインテントロック（`IX`）を取る操作が、write ticket を1つずつ使う。

`serverStatus` の `wiredTiger.concurrentTransactions.write` は3つの値を出す。

- `out`: いま使用中の ticket 数
- `available`: 残りの ticket 数
- `totalTickets`: 全体の ticket 数

列に並んだ操作の数は `globalLock.currentQueue` で見る。4.2 のソースでは、この値は ticket を待つ操作とロックを待つ操作を合わせて数える（`lock_state.cpp:296-303`、`lock_state.cpp:341`）。この値だけでは両者を区別できない。

### スナップショット

スナップショットは、トランザクションが開始した瞬間にまだコミットされていないトランザクション ID のリストである。トランザクションは、このリストに入っているトランザクションが書いた値を見ない。読み取りトランザクションも開始時にスナップショットを作る。

スナップショットを作る関数は `__wt_txn_get_snapshot` である（`txn.c:148-248`、r4.2.12）。順序は次のとおりである。

1. グローバルなトランザクション状態 `txn_global` の読み取りロック（`txn_global->rwlock`）を取る。
2. 全セッションの状態配列を最初から最後まで走査する。
3. 進行中のトランザクション ID を集めてスナップショットに入れる。
4. 読み取りロックを解放する。

進行中の書き込みトランザクションがなければ、2〜3の手順を飛ばす（ソースコメント "For pure read-only workloads, avoid scanning."）。書き込みが混ざる負荷では、毎回配列全体を走査する。

## pause ループ: スナップショットが ID の割り当てを待つ方法

書き込みトランザクションはロックなしで ID を受け取る（`txn.i:912-918`）。

1. 自分のセッション状態に `is_allocating` の印を立てる。
2. グローバルカウンターをアトミックに1増やす。
3. 受け取った ID をセッション状態に公開する。
4. `is_allocating` の印を下ろす。

スナップショットを作るスレッドは配列を走査中に `is_allocating` が立ったセッションに出会うと、その場で待つ。以下は `src/third_party/wiredtiger/src/txn/txn.c`（r4.2.12）の抜粋である。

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

`WT_PAUSE()` は x86 では `pause` 命令1行である（`gcc.h:160`）。

```c
#define WT_PAUSE() __asm__ volatile("pause\n" ::: "memory")
```

このループには yield（OS に CPU を返す呼び出し）も sleep も反復回数の上限もない。そのため待っているスレッドは、OS が強制的に降ろすまで CPU を握ったまま `pause` だけを繰り返す。古いトランザクション ID を計算する `__txn_oldest_scan` にも同じループがある（`txn.c:278-299`）。

### rwlock を待つコードとの比較

同じ WiredTiger の中でも、rwlock そのものを待つコードは段階を踏んで CPU を手放す（`mtx_rw.c:244-253`）。

| 待つ対象 | 第1段階 | 第2段階 | 第3段階 |
|---|---|---|---|
| rwlock の取得 | `pause` 1,000回 | yield 200回 | 条件変数での待機（最大 10ms）を繰り返す |
| 他のセッションの ID 割り当て | `pause` の無限反復 | なし | なし |

## livelock が起きる順序

ID の割り当ては数命令で終わる。普段はスナップショットを作るスレッドも、`pause` 数回でループを抜ける。実行待ちスレッド（CPU を受け取る順番を待っている実行可能状態のスレッド）がコアより多いと、次の順序が起きうる。

1. ticket を受け取った書き込みスレッド A が `is_allocating` を立てる。
2. その瞬間、OS が A を CPU から降ろす。
3. 他のスレッド B、C、D…がトランザクションを開始してスナップショットを作る。配列を走査中に A のセッションで止まり、`pause` ループを回る。
4. B、C、D…は CPU を手放さない。コアがこれらのスレッドで埋まる。
5. A は再び CPU を受け取らないと `is_allocating` を下ろせない。ところが、コアを占有しているスレッドがすべて A を待っている。
6. エンジン内の操作が終わらないので、ticket が戻ってこない。新しいリクエストは ticket の列に積み上がる。

A が再び CPU を受け取れば livelock は解ける。しかし4〜5の段階が繰り返されると、スループットが底をついた状態が長く続きうる。

この順序は、WiredTiger のチケット WT-8670 の作成者が書き残したものである。原文は "My understanding is that" で始まる**仮説**である。

> "if an allocating thread gets scheduled out, it could take a long time for it to resume execution because all threads creating a snapshot will be spinning on that loop"

同じチケットに載っている測定値は約4%のスループット低下である。比較対象は、スナップショットの作成をミューテックスで直列化した場合である。条件は YCSB 50read50update、スレッド32個、CPU 16個だった。この条件ではスループットは崩壊しなかった。スレッドがコアよりはるかに多いときに、上の順序がスループットの崩壊につながるかを測った公開資料は見つけられなかった。

## デッドロックと livelock の比較

| 区分 | デッドロック | この記事の livelock |
|---|---|---|
| 待ち方 | 眠ったまま相手のロックを待つ | `pause` ループで起きたまま待つ |
| CPU | ほとんど使わない | コアを使い切る |
| ロックの循環 | ある | ない（待つ対象は `is_allocating` の印） |
| 解ける条件 | 片方を強制的に断ち切る必要がある | 追い出されたスレッドが再び CPU を受け取れば解ける |

CPU が100%なのにロックの循環待ちが見えなければ、この livelock を疑う。

## 運用で見えるシグナル

以下はメカニズムから導いた一般的な傾向である。数値の基準は設けない。

- **CPU user がほぼ100%なのに iowait はほぼ0である。** `pause` はディスクを待たないユーザー空間の命令である。
- **コンテキストスイッチ（context switch）が急減する。** `pause` ループはシステムコールをしないので、自分から CPU を手放さない。rwlock 待ちであれば、yield と条件変数での待機のためにコンテキストスイッチが増えていたはずである。
- **実行待ちスレッド数が使用中の ticket 数に追随する。** ticket を握ったスレッドのほとんどが `pause` ループを回り、実行可能状態に残る。`vmstat` の `r` 列と `concurrentTransactions.write.out` を並べて見る。
- **書き込みスループットが崩壊する。** エンジン内の操作がスナップショットの段階で前に進めない。
- **ticket の枯渇と `currentQueue` の増加は、CPU 飽和より遅れて来ることがある。** 終わらない操作が ticket を握っているからである。

解釈するときは2つを合わせて見る。

- **これらのシグナルは間接的な指標である。** 確定するにはスレッドスタックを見る必要がある。`perf` や `pstack` で、多数のスレッドが `__wt_txn_get_snapshot` にいるかを確認する。
- **`txn global` ロック待ちの指標も一緒に上がることがある。** スナップショットを作るスレッドは、`txn_global->rwlock` の読み取りロックを握ったまま `pause` ループを回る。古い ID を更新する側は、同じ rwlock の書き込みロックを待つ（`txn.c:392-396`）。この指標だけを見て rwlock の競合を原因と断定しない。

## MongoDB 7.0 の動的な同時実行制御と修正状況

MongoDB 7.0 からは、ticket 数を固定せず、スループットを見ながら調整する。アルゴリズムは `storageEngineConcurrencyAdjustmentAlgorithm` のデフォルト値 `throughputProbing` である。上限は128である。公式ドキュメントは目的を "to optimize database throughput during overload" と記している。

この機能がこの記事の livelock を減らすという公式の記述や測定は見つけられなかった。ticket が減れば、同時にスナップショットを作るスレッドも減るので、livelock が起きる確率は下がるかもしれない。これは推論である。

`pause` ループの修正状況は、2026-11-05 時点で次のとおりだった。

- WT-9074 "Reconsider spinlocks in transaction ID allocation path" は In Code Review の状態である。fixVersion はない。
- 修正 PR wiredtiger/wiredtiger#14958 はオープンのままで、マージされていない。WT-18936 は、この PR がスナップショットの待ち時間に上限を設けると説明している。
- WiredTiger の `develop` ブランチの `src/txn/txn.c` にも、`is_allocating` を待つ同じループが残っている。

MongoDB 4.2 は 2023-04-30 にサポートが終了した（EOL）。

## 実践ガイド

- [ ] 同時に書き込む主体の数とバーストを減らす。コンシューマー・ワーカーの数とバッチの同時実行数を、コア数と合わせて見る。
- [ ] ticket 数とスレッド数をコア数と比べる。4.2 のデフォルトの write ticket 128 は、コアが少ないノードでは実行待ちスレッドをコアよりはるかに多く生みうる。
- [ ] 上のシグナルをアラートに設定する。「CPU 高 + iowait 低 + コンテキストスイッチ急減」の組み合わせを1つのアラートにまとめる。
- [ ] 疑わしければ `perf top -p <mongod pid>` で `__wt_txn_get_snapshot` の比重を見る。
- [ ] ノードがすでに止まったときの対応手順は [killOp・stepDown は協調型である (4/6)](/ja/dev/MongoDB/cooperative-interrupt-killop-stepdown) に従う。

## 落とし穴

> [!WARNING]
> **ticket の枯渇を原因と断定しない。** ticket の枯渇は、CPU 飽和の後についてくる結果かもしれない。ticket だけを増やすと、`pause` ループを回るスレッドが増えて状況が悪化しうる（推論）。\
> **`maxTimeMS` と `killOp` は `pause` ループ内のスレッドを止められない。** どちらも操作が自分で中断の要否を確認するときにだけ効くが、このループにはそのような確認がない（[第4/6回](/ja/dev/MongoDB/cooperative-interrupt-killop-stepdown)）。\
> **failover が起きないことがある。** heartbeat はエンジンを経由しない（[第5/6回](/ja/dev/MongoDB/primary-alive-but-stuck)）。

## 自分で再現してみる

実行で検証していない手順である。下の結果はソースから導いた予想である。

1. コア数の少ない VM に MongoDB 4.2 系の `mongod` を1つ立ち上げる（例: 2〜4 vCPU、例示値）。
2. YCSB でコア数よりはるかに多い同時書き込みをかける（例: スレッド256個、例示値）。

   ```bash
   ./bin/ycsb load mongodb -s -P workloads/workloada -p mongodb.url=mongodb://<host>:27017/ycsb
   ./bin/ycsb run  mongodb -s -P workloads/workloada -p mongodb.url=mongodb://<host>:27017/ycsb -threads 256
   ```

3. 別のターミナルで `sudo perf top -p $(pgrep -x mongod)` を実行してホットスポットを見る。
4. さらに別のターミナルで `vmstat 1` を実行し、`r`（実行待ち）と `cs`（コンテキストスイッチ）の列を見る。
5. 比較のために `wiredTigerConcurrentWriteTransactions` をコア数近くまで下げ（`setParameter`）、同じ負荷を再びかける。

予想される結果は次のとおりである。

- 手順2の負荷で、`perf top` の上位に `__wt_txn_get_snapshot` が見える。
- `vmstat` で `r` がコア数よりはるかに大きく、`wa` は0に近い。`cs` は負荷の序盤より低くなる。
- 手順5では、`__wt_txn_get_snapshot` の比重と `r` が減る。

WT-8670 の測定のように、低下が数%にとどまり、livelock まで至らないこともありうる。

## 確認できていないこと

> [!WARNING]
> - スレッドがコアの何倍多ければこのループがスループットの崩壊につながるかについての公開測定
> - MongoDB 7.0 の `throughputProbing` がこの livelock を実際に減らすか
> - MongoDB 7.0・8.0 のリリースに同梱された WiredTiger の該当コード。この記事は 4.2.12 と WiredTiger の `develop` だけを確認した
> - `perf` に見える実際のシンボル名。コンパイラーが `__wt_txn_get_snapshot` をインライン化すると、別の関数名で見えることがある

## 参考資料

- [txn.c スナップショットの作成 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/txn/txn.c): github.com
- [txn.i ID の割り当て (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/include/txn.i): github.com
- [gcc.h WT_PAUSE (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/include/gcc.h): github.com
- [mtx_rw.c rwlock の待機 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/third_party/wiredtiger/src/support/mtx_rw.c): github.com
- [wiredtiger_kv_engine.cpp ticket のデフォルト値 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/storage/wiredtiger/wiredtiger_kv_engine.cpp): github.com
- [lock_state.cpp ticket の取得 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/concurrency/lock_state.cpp): github.com
- [MongoDB 4.2 parameters ドキュメントのソース](https://github.com/mongodb/docs/blob/v4.2/source/reference/parameters.txt): github.com
- [MongoDB 4.2 serverStatus ドキュメントのソース](https://github.com/mongodb/docs/blob/v4.2/source/reference/command/serverStatus.txt): github.com
- [MongoDB 7.0 動的な同時実行制御ドキュメントのソース](https://github.com/mongodb/docs/blob/v7.0/source/includes/7.0-concurrent-transactions.rst): github.com
- [WT-8670](https://jira.mongodb.org/browse/WT-8670): jira.mongodb.org
- [WT-9074](https://jira.mongodb.org/browse/WT-9074): jira.mongodb.org
- [WT-18936](https://jira.mongodb.org/browse/WT-18936): jira.mongodb.org
- [wiredtiger PR #14958](https://github.com/wiredtiger/wiredtiger/pull/14958): github.com
- [WiredTiger develop txn.c](https://github.com/wiredtiger/wiredtiger/blob/develop/src/txn/txn.c): github.com
- [MongoDB 製品ライフサイクル](https://www.mongodb.com/legal/support-policy/lifecycles): mongodb.com

## 関連ドキュメント

- [ORDERED bulk と hashed シャードキーが生む往復 (1/6)](/ja/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [アプリケーションの再試行と retryWrites (2/6)](/ja/dev/MongoDB/retry-writes-and-app-retry): dev/MongoDB/retry-writes-and-app-retry
- [killOp・stepDown は協調型である (4/6)](/ja/dev/MongoDB/cooperative-interrupt-killop-stepdown): dev/MongoDB/cooperative-interrupt-killop-stepdown
- [生きているのに仕事ができない primary (5/6)](/ja/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
- [secondaryPreferred と StaleConfig (6/6)](/ja/dev/MongoDB/secondary-read-staleconfig): dev/MongoDB/secondary-read-staleconfig
