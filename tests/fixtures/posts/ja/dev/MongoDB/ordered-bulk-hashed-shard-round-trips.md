---
title: "MongoDB hashed シャードキーのコレクションに ORDERED bulk 1,000件を送ると約800回の直列往復になる"
description: "hashed シャードキーでシャーディングしたコレクションに ORDERED bulk を送ると、mongos は送信先の shard が変わるたびにバッチを区切って応答を待つ。そのため shard 5個では1,000件が約800回の直列往復になる。"
createdAt: 2026-11-05T02:20:00.000Z
updatedAt: 2026-11-05T02:20:00.000Z
tags: [mongodb, sharding, bulk-write, hashed-shard-key, mongos, spring-data-mongodb]
series: { id: mongodb-ops, order: 1 }
---

> [!NOTE]
> **対象バージョン**: MongoDB 4.2(ソースは `r4.2.12` タグ、4.2 公式ドキュメント)。4.2 は 2023-04-30 にサポートが終了した。4.4 以降の mongos の動作は確認していない。[^unverified-v44]

## 要約

ORDERED bulk を受け取った mongos は、同じ shard に向かう連続区間だけを 1 つのバッチにして送り、その応答を受け取ってから次のバッチを作る。hashed シャードキーは bulk の中で隣り合うドキュメントを複数の shard に散らすため、バッチはほぼドキュメントごとに途切れる。

ドキュメント $n$ 件、shard $S$ 個のとき、期待される往復回数は次のとおり。

$$
1 + (n - 1)\left(1 - \frac{1}{S}\right)
$$

1,000 件を shard 5 個に送ると**約 800 回**になる。順序に依存しない bulk は `BulkMode.UNORDERED` に変えると、mongos が shard ごとのバッチを一度に同時に送る。

## 背景知識

### bulk 書き込み

bulk 書き込みは insert、update、replace、delete を 1 つのリクエストにまとめて送る方法である。シェルでは `db.collection.bulkWrite()`、Spring Data MongoDB では `BulkOperations` を使う。モードは 2 つある。[^bulk]

| モード | 実行方法 | 途中でエラーが出たら |
|---|---|---|
| ordered(既定値) | 順番に 1 件ずつ実行する | 残りを処理せずに返す |
| unordered | 並列に実行できる(保証はしない) | 残りの処理を続ける |

### mongos は bulk を shard ごとの子バッチに分ける

シャードクラスターでは、クライアントは mongos(ルーター)に接続する。mongos は書き込みごとにシャードキーを見て、どの shard に送るかを決める。次に、同じ shard に向かう書き込みを集めて子バッチ(child batch)を作り、送信する。

クライアントから見るとリクエストは 1 回である。しかし mongos と shard の間では、子バッチの数だけ往復が発生する。この記事でいう往復は、この mongos ↔ shard の往復を指す。

### hashed シャードキーは隣のドキュメントを散らす

hashed シャードキーは、フィールド値のハッシュ値でチャンクを分ける。4.2 公式ドキュメントにはこうある。[^hashed]

> Post-hash, documents with "close" shard key values are unlikely to be on the same chunk or shard

同じ商品の店舗 1 番と店舗 2 番のドキュメントはキーが似ているが、ハッシュ後は別の shard にある可能性が高い。データを均等に広げる代わりに払うコストである。

## ORDERED と UNORDERED はバッチの作り方が違う

### mongos のソースが定めるルール

mongos は `BatchWriteOp::targetBatch` で子バッチを作る。[^source] コメントは ordered のルールをこう説明している。

```cpp title="src/mongo/s/write_ops/batch_write_op.cpp"
// Targeting of ordered batches is a bit more complex - to respect the ordering of the
// batch, we can only send:
// A) a single targeted batch to one shard endpoint
// B) multiple targeted batches, but only containing targeted writes for a single write op
```

1 つの書き込みが 1 つの shard だけに向かう通常の場合は A が当てはまる。そのため ordered モードでは、**同じ shard に向かう連続区間 1 つが往復 1 回**になる。unordered モードは残りの書き込みをすべて振り分け、shard ごとに 1 つにまとめる。バッチを区切る条件は 3 つある。

- 子バッチが `kMaxWriteBatchSize`(100,000 件)に達した
- 子バッチが 16MB(`BSONObjMaxUserSize`)を超えた
- 同じ shard に shard version の異なるバッチが必要になった

### ドキュメント 8 件の例

shard が A、B、C の 3 つあり、ドキュメント 8 件が A、B、B、C、A、C、C、B の順に割り当てられたとする。割り当ては例である。

```mermaid
sequenceDiagram
    participant M as mongos
    participant A as shard A
    participant B as shard B
    participant C as shard C
    Note over M,C: ORDERED 6周
    M->>A: d1
    A-->>M: 応答
    M->>B: d2, d3
    B-->>M: 応答
    M->>C: d4
    C-->>M: 応答
    Note over M,C: 同じ方法であと3周
    Note over M,C: UNORDERED 1周
    par 同時に送信
        M->>A: d1, d5
    and
        M->>B: d2, d3, d8
    and
        M->>C: d4, d6, d7
    end
```

### 1,000 件が約 800 回の往復になる計算

ORDERED の往復回数は、バッチが途切れた回数に 1 を足した値である。隣り合う 2 件が同じ shard にある確率は $1/S$、異なる確率は $1 - 1/S$ である。1,000 件なら境界は 999 か所ある。shard が 5 個なら、そのうち約 799 か所でバッチが途切れる。[^unverified-chunk]

| shard 数 | ORDERED の期待往復回数 | UNORDERED の周回数 | 同時リクエスト数 |
|---:|---:|---:|---:|
| 2 | 500.5 | 1 | 2 |
| 3 | 667 | 1 | 3 |
| 4 | 750.25 | 1 | 4 |
| 5 | 800.2 | 1 | 5 |
| 6 | 833.5 | 1 | 6 |
| 8 | 875.125 | 1 | 8 |

> [!IMPORTANT]
> 書き込みスループットを上げようと shard を追加すると、ORDERED bulk 1 つはかえって細かく分割される。

## ORDERED bulk 1 つの寿命はすべての shard にまたがる

shard が 1 つ遅くなると、その bulk 全体が止まる。shard 5 個なら、bulk 1 つは各 shard を平均 160 回(800 ÷ 5)通る。1 つの shard の応答が 10 倍遅くなると、bulk はその遅い応答を 160 回順番に待つ。

下の表は、毎秒 bulk 20 個、往復の固定コスト 1ms、ドキュメント 1 件 0.2ms として、リトルの法則で計算した例である。

| 状況 | bulk 1 つの時間 | 同時に処理中の bulk 数 |
|---|---:|---:|
| ORDERED、正常 | 1.0 秒 | 20 |
| ORDERED、shard 1 つが遅い | 約 2.8 秒 | 約 56 |
| UNORDERED、正常 | 41ms | 約 0.8 |
| UNORDERED、shard 1 つが遅い | 410ms | 約 8 |

UNORDERED も最も遅い shard を待つ。ただし、その待ちは 1 回で済む。

## Spring Data MongoDB のコード例

bulk を作る前に `_id` ごとに最後の値だけを残し、モードを変える。[^unverified-code]

```diff title="StoreInventoryWriter.kt"
 fun saveAll(items: List<StoreInventory>) {
-    val ops = mongoTemplate.bulkOps(BulkMode.ORDERED, StoreInventory::class.java)
-    items.forEach { item ->
+    val deduped = items.associateBy { it.id }.values.toList()
+    val ops = mongoTemplate.bulkOps(BulkMode.UNORDERED, StoreInventory::class.java)
+    deduped.forEach { item ->
```

UNORDERED はエラーが出ても残りの処理を続ける。そのため、失敗した位置のドキュメントだけを選んで処理し直す。

```kotlin title="StoreInventoryWriter.kt"
try {
    ops.execute()
} catch (e: BulkOperationException) {
    // index はその書き込みが bulk の何番目かを示す
    val failed = e.errors.map { deduped[it.index] }
    retryOrDeadLetter(failed)
}
```

> [!TIP]
> 公式 Java ドライバーを直接使う場合は、オプション 1 行で変えられる。`BulkWriteOptions().ordered(false)`

> [!CAUTION]
> UNORDERED で同じドキュメントが 1 つの bulk に 2 回入ると、どちらの書き込みが最後に反映されるかは予測できない。

## 実践チェックリスト

- [x] bulk が順序に依存するか確認する
- [x] 順序に依存しなければ ~~ORDERED~~ UNORDERED に変える
- [ ] 部分的な失敗を処理するコードを一緒に入れる
  - 失敗した `index` だけを再試行するか、別のキューに送る
- [ ] shard を増やす前に ORDERED bulk がないか探す

> [!WARNING]
> Spring Data MongoDB の `bulkOps` もシェルの `bulkWrite()` も、既定のモードは ordered である。モードを書いていなければ ORDERED で動いている。

## 自分で再現する

実行して検証した手順ではない。結果はソースに基づく予想である。

<details>
<summary>再現手順を開く</summary>

1. ローカルに shard 5 個のクラスターを起動する。

   ```bash
   mlaunch init --replicaset --nodes 1 --sharded 5
   ```

2. mongos に接続し、コレクションを hashed シャードキーでシャーディングする。
3. 各 shard の primary で `db.serverStatus().metrics.commands.update.total` の値を記録する。
4. `_id` が異なる replace 1,000 件を `{ ordered: true }` で送る。
5. 各 shard の同じ値をもう一度読み、増加分を合計する。

</details>

[^unverified-v44]: 4.4 以降の mongos のバッチルールが同じかどうかは確認していない。根拠は 4.2 のソースとドキュメントである。
[^bulk]: [Bulk Write Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/bulk-write-operations.txt) の Ordered vs Unordered Operations の節。
[^hashed]: [Hashed Sharding (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/hashed-sharding.txt)
[^source]: [batch_write_op.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/s/write_ops/batch_write_op.cpp) 263-292 行のコメント。
[^unverified-chunk]: ドキュメントがすべての shard に均等かつ独立に割り当てられると仮定した値である。チャンクが 1 つの shard に偏ると往復回数は減る。どれだけ減るかは計算していない。
[^unverified-code]: Kotlin の例は Spring Data MongoDB の `BulkOperations` API で書いたが、実行していない。
