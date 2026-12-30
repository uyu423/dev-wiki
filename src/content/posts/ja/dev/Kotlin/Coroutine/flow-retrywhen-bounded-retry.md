---
title: "Kotlin Flow retryWhenで試行回数が保証される再試行を作る"
description: "Kotlin Flowのflow、retryWhen、single、Result.foldを組み合わせて、試行回数の上限が保証される再試行を作る方法を、背景知識・シナリオ別の図・テストとともに説明する。"
createdAt: 2026-09-29T14:00:43.033Z
updatedAt: 2026-09-29T14:00:44.273Z
tags: ["kotlin","cold-flow","retry","retrywhen","flow","coroutines"]
---

> [!NOTE]
> Kotlin Flowの`retryWhen`で**試行回数が保証される再試行**を作る方法を説明する。`flow { } → retryWhen { } → single()`で単発のsuspend呼び出しを包み、`Result.fold`で成功と失敗を分けるパターンである。Flowを初めて扱う開発者がこのパターンを読んだり自分で組んだりするときに必要な背景知識と、シナリオ別の動作を図でまとめた。

> [!TIP]
> 基準: Kotlin 2.0.0、kotlinx.coroutines **1.8.1**（2026-09確認）。本文に引用したライブラリのコードは1.8.1のソースから写した。例はこのバージョンでコンパイルし、10個のシナリオを実行して確認した。

## このパターンが解決する問題

外部HTTP APIを呼ぶsuspend関数がある。一時的な失敗（503、接続切断）なら再試行したい。条件は3つある。

- 再試行の回数は呼び出す側が決める
- 応答によって待ち時間が違う。503なら`Retry-After`ヘッダーの分だけ待つ
- 何があっても決まった回数を超えずに終わる

`while (true)`の中に脱出条件を複数置く方法もある。しかし脱出条件を1つ誤って消しただけで、終わらないループになる。以下のパターンは終了条件を試行回数の比較1か所にまとめる。

## サンプルコード

天気予報APIを呼ぶサービスとする。実際のHTTPクライアントの代わりにインターフェースを置く。

```kotlin
data class Forecast(val city: String, val summary: String)

// 4xx・5xx応答を受け取るとクライアントが投げる例外
class HttpStatusException(val status: Int, val retryAfterSeconds: Long?) : RuntimeException("HTTP $status")

interface ForecastApi {
    // 応答をまったく受け取れなければIOExceptionを投げる
    suspend fun fetch(requestId: String, city: String): Forecast
}

data class RetryPolicy(val maxAttempts: Int) {
    companion object {
        val NO_RETRY = RetryPolicy(maxAttempts = 1)
    }
}

sealed interface FetchResult {
    val attempts: Int

    data class Success(override val attempts: Int, val forecast: Forecast) : FetchResult

    data class Failure(override val attempts: Int, val status: Int) : FetchResult
}
```

再試行するかどうかと待ち時間は、応答の状態で決める。

```kotlin
private const val MAX_RETRY_AFTER_SECONDS = 25L

// 再試行してよければ待つ秒数を、そうでなければnullを返す
fun retryDelaySeconds(e: HttpStatusException): Long? {
    return when (e.status) {
        503 -> (e.retryAfterSeconds ?: 0L).coerceAtMost(MAX_RETRY_AFTER_SECONDS)
        502 -> 0L
        else -> null
    }
}
```

中核となる関数である。

```kotlin
class ForecastService(private val api: ForecastApi) {
    suspend fun fetchForecast(city: String, policy: RetryPolicy): FetchResult {
        var attempts = 0

        return runCatchingCancellable {
            flow {
                attempts++
                emit(api.fetch(requestId = "forecast:$city:$attempts", city = city))
            }.retryWhen { cause, retriedCount ->
                if (retriedCount + 1 >= policy.maxAttempts) {
                    return@retryWhen false
                }
                val delaySeconds = when (cause) {
                    is IOException -> 0L
                    is HttpStatusException -> retryDelaySeconds(cause)
                    else -> null
                } ?: return@retryWhen false

                delay(delaySeconds.seconds)
                true
            }.single()
        }.fold(
            onSuccess = { forecast -> FetchResult.Success(attempts = attempts, forecast = forecast) },
            onFailure = { e ->
                if (e !is HttpStatusException) {
                    throw e
                }
                FetchResult.Failure(attempts = attempts, status = e.status)
            },
        )
    }
}
```

`runCatchingCancellable`は標準ライブラリの関数ではない。標準の`runCatching`が`CancellationException`まで飲み込む問題（[kotlinx.coroutines#1814](https://github.com/Kotlin/kotlinx.coroutines/issues/1814)）を避けるために、よく自前で定義するヘルパーである。

```kotlin
inline fun <R> runCatchingCancellable(block: () -> R): Result<R> {
    return try {
        Result.success(block())
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        Result.failure(e)
    }
}
```

## 全体の流れ

```mermaid
graph TD
    A["fetchForecast呼び出し<br/>attempts = 0"] --> B["singleが収集を開始"]
    B --> C["flowブロック実行<br/>attempts++"]
    C --> D{"api.fetchの結果"}
    D -->|応答を受信| E["emit"]
    E --> F["singleが値を1個返す"]
    F --> G["fold onSuccess<br/>Success"]
    D -->|例外| H["retryWhen判定関数"]
    H --> I{"retriedCount + 1 >= maxAttempts"}
    I -->|はい| X["false: 元の例外をそのまま投げる"]
    I -->|いいえ| J{"再試行の対象か"}
    J -->|いいえ| X
    J -->|はい| K["delay後にtrue"]
    K --> C
    X --> L["runCatchingCancellableが<br/>Result.failureとして受ける"]
    L --> M{"fold onFailure<br/>HttpStatusExceptionか"}
    M -->|はい| N["Failure"]
    M -->|いいえ| O["例外を伝播"]
```

要点は2つある。

- **再試行する主体は`retryWhen`である。** 判定関数が`true`を返すと、`retryWhen`が上流のflowを最初からもう一度収集する。そのため`flow { }`ブロックがもう一度実行される。
- **終了条件は試行回数である。** `retriedCount + 1 >= maxAttempts`なら、判定関数は無条件に`false`を返す。そのため呼び出し回数は`maxAttempts`を超えない。

## 背景知識1. Flowは収集するたびに最初から実行される

`flow { }`ビルダーはブロックをすぐには実行しない。誰かが収集（`collect`）したときに実行し、再度収集するとブロックを最初からもう一度実行する。このようなflowをcold flowと呼ぶ。

```kotlin
val numbers = flow {
    println("ブロック開始")
    emit(1)
}

numbers.collect { println(it) }   // "ブロック開始", 1
numbers.collect { println(it) }   // "ブロック開始", 1  ← ブロックがもう一度実行される
```

この性質が再試行の土台である。`retryWhen`は失敗した呼び出しを巻き戻すのではない。上流のflowを**新しく収集**するだけである。新しく収集するとブロックが最初から実行され直し、その中の`api.fetch`が再び呼ばれる。例の`attempts`が増える理由も同じである。`retryWhen`がカウントを増やすのではなく、ブロックが再実行されるので`attempts++`がもう一度実行される。

演算子は中間演算子と終端演算子に分かれる。`retryWhen`のような中間演算子は新しいflowを作って返すだけで、何も実行しない。`single()`や`collect()`のような終端演算子を呼んではじめてチェーン全体が動く。例で実際に呼び出しを開始させるのは、チェーン末尾の`.single()`である。

## 背景知識2. retryWhenは判定関数がtrueの間、再収集する

kotlinx.coroutines 1.8.1の実装は短い。原文のまま写す。

```kotlin
public fun <T> Flow<T>.retryWhen(predicate: suspend FlowCollector<T>.(cause: Throwable, attempt: Long) -> Boolean): Flow<T> =
    flow {
        var attempt = 0L
        var shallRetry: Boolean
        do {
            shallRetry = false
            val cause = catchImpl(this)
            if (cause != null) {
                if (predicate(cause, attempt)) {
                    shallRetry = true
                    attempt++
                } else {
                    throw cause
                }
            }
        } while (shallRetry)
    }
```

動作は5つにまとめられる。

- 上流が例外なく終われば、ループを抜ける
- 上流が例外を投げると`predicate(cause, attempt)`を呼び、`true`なら`attempt`を1増やしてから再収集する
- `predicate`が`false`なら、元の例外`cause`を包まずそのまま投げる
- `attempt`は0から数える（最初の失敗のときは0）
- `predicate`は`suspend`関数なので、中で`delay`で待ってから`true`を返せば「待機後に再試行」になる

`retryWhen`が捕まえない例外が2種類ある。内部の`catchImpl`がこの2つをそのまま投げる。

- **下流（downstream）で起きた例外** — `single()`や収集側のコードが投げた例外
- **キャンセル例外** — コルーチンがキャンセルされるときに起きる`CancellationException`

そのため、呼び出したコルーチンがキャンセルされると、再試行で引き止めずにすぐキャンセルされる。例の`runCatchingCancellable`もキャンセル例外を再びスローするので、キャンセルが`Failure`結果に変わって飲み込まれることはない。

`retry(retries)`は`retryWhen`を薄く包んだものである。1.8.1の実装は`retryWhen { cause, attempt -> attempt < retries && predicate(cause) }`の1行である。例は例外の種類と応答ごとに待ち時間が違うので、`retryWhen`を直接使う。

> [!WARNING]
> `retryWhen`の`attempt`と`retry(retries)`の`retries`は**再試行回数**である。**全体の試行回数**はこれに1を足した値になる。例が`retriedCount + 1`と`maxAttempts`を比較する理由である。

## 背景知識3. single()は値がちょうど1個でなければならない

`single()`は終端演算子である。flowを収集して値を1つ返す。KDocによると、空のflowなら`NoSuchElementException`を、要素が2つ以上なら`IllegalArgumentException`を投げる。

例の`flow { }`ブロックは、1回実行されるごとに`emit`を最大1回行う。失敗した試行は`emit`の前に例外が起きるので、値を出さない。そのため`single()`が受け取る値は**成功した最後の試行の応答1つ**である。上流が最後まで例外で終わったときは、`single()`もその例外をそのまま投げる。

## 背景知識4. Result.foldで成功と失敗を分ける

`Result.fold(onSuccess, onFailure)`は、成功なら`onSuccess`を、失敗なら`onFailure`を呼んで、その戻り値を返す。どちらのラムダも`inline`なので、`onFailure`の中で`throw`すると、関数の外へ例外がそのまま出る。

例はこの性質を使って、例外を2種類に分ける。

| 最後まで失敗した例外 | 意味 | 結果 |
|---|---|---|
| `HttpStatusException` | サーバーが4xx・5xxで応答した | `Failure(status)`として返す |
| `IOException` | 応答を受け取れなかった | 例外を伝播 |
| その他の例外 | 想定外の失敗 | 例外を伝播 |
| `CancellationException` | コルーチンのキャンセル | `runCatchingCancellable`が再スローし、キャンセルがそのまま進む |

応答は受け取ったが失敗した場合は、呼び出し側が結果として受け取って分岐する。応答自体がない場合は、例外で知らせる。

## retriedCountとattemptsの関係

判定関数に渡される`retriedCount`は0から数える。`attempts`は`flow { }`ブロックが実行されるたびに1ずつ増える。判定関数が呼ばれる時点では、常に`attempts = retriedCount + 1`である。`maxAttempts = 2`の場合を追うと次のとおりになる。

| 時点 | `attempts` | requestIdの末尾 | `retriedCount` | `retriedCount + 1 >= 2` | 結果 |
|---|---:|---|---:|---|---|
| 1回目の呼び出しが失敗 | 1 | `:1` | 0 | 偽 | 再試行の対象なら再収集 |
| 2回目の呼び出しが失敗 | 2 | `:2` | 1 | 真 | `false`: 例外をそのまま投げる |

3回目の呼び出しは起きない。終了はループ内の脱出条件ではなく、試行回数の比較で決まる。

## シナリオ別の動作

### 503を受け取り、再試行して成功する

```mermaid
sequenceDiagram
    participant S as fetchForecast
    participant W as retryWhen
    participant F as flowブロック
    participant A as ForecastApi
    S->>W: singleが収集を開始
    W->>F: 収集, attempts=1
    F->>A: fetch forecast:Seoul:1
    A-->>F: HttpStatusException 503, Retry-After 7
    F-->>W: 例外
    W->>W: 判定関数 cause, retriedCount=0
    Note over W: 0+1 >= 2 は偽<br/>7秒待機
    W->>W: delay 7秒後にtrue
    W->>F: 再収集, attempts=2
    F->>A: fetch forecast:Seoul:2
    A-->>F: Forecast
    F-->>S: emit, singleが値を返す
    S->>S: fold onSuccess, Success attempts=2
```

2つのリクエストのrequestIdは`:1`、`:2`で異なる。サーバーログでは、この接尾辞で同じ呼び出しの再試行を区別できる。

### 再試行を使い切っても503である

```mermaid
sequenceDiagram
    participant S as fetchForecast
    participant W as retryWhen
    participant F as flowブロック
    participant A as ForecastApi
    W->>F: 収集, attempts=1
    F->>A: fetch :1
    A-->>W: 503 例外
    W->>W: retriedCount=0, 待機後にtrue
    W->>F: 再収集, attempts=2
    F->>A: fetch :2
    A-->>W: 503 例外
    W->>W: retriedCount=1, 1+1 >= 2 なのでfalse
    W-->>S: 503 例外をそのまま投げる
    S->>S: Result.failure, fold onFailure
    S->>S: Failure status=503, attempts=2
```

応答のある失敗は、最後まで失敗しても例外ではなく`Failure`結果として返る。`IOException`が2回起きた場合は同じ経路を進み、`fold`で分かれて例外が伝播する。

## テストで確認する

JUnit 5・AssertJで書いたテストである。`runTest`は仮想時間を使うので、`delay(7秒)`を実際には待たない。`testTimeSource`で経過した仮想時間を測れば、待機ロジックが抜けたときにテストが失敗する。

```kotlin
class ForecastServiceTest {
    // 呼び出しごとに用意された動作を順に実行する偽のAPI
    private class ScriptedApi(private val steps: List<() -> Forecast>) : ForecastApi {
        private var calls = 0

        override suspend fun fetch(requestId: String, city: String): Forecast {
            return steps[calls++]()
        }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `503ならRetry-After分だけ待ってから再試行して成功する`() = runTest {
        // given: 1回目は503(Retry-After 7)、2回目は成功
        val forecast = Forecast("Seoul", "晴れ")
        val api = ScriptedApi(listOf({ throw HttpStatusException(503, retryAfterSeconds = 7) }, { forecast }))
        val startMark = testTimeSource.markNow()

        // when
        val result = ForecastService(api).fetchForecast("Seoul", RetryPolicy(maxAttempts = 2))

        // then
        assertThat(startMark.elapsedNow()).isEqualTo(7.seconds)
        assertThat(result).isEqualTo(FetchResult.Success(attempts = 2, forecast = forecast))
    }
}
```

> [!WARNING]
> `testTimeSource`と`testScheduler.currentTime`は1.8.1では`@ExperimentalCoroutinesApi`である。opt-inがないとコンパイル警告が出る。仮想時間を読むテストにだけ付ける。

## 混同しやすい点

- **`attempts`はflowブロックが再実行されたときに増える。** `retryWhen`が増やす値ではない
- **`false`を返すと元の例外がそのまま出る。** 包まれないので、`fold`で`is`検査によって型を分けられる
- **待機は判定関数の中の`delay`である。** 判定関数が`suspend`だから可能になる
- **キャンセルは再試行にも結果変換にも引っかからない。** `retryWhen`は捕まえず、`runCatchingCancellable`も再スローする
- **値を2回`emit`すると、`single()`が`IllegalArgumentException`を投げる。** flowブロックを修正するときは、`emit`が1回だけか確認する必要がある
- **変数`attempts`は1回の呼び出しの中だけで使う。** チェーンが逐次で動くので、同時アクセスはない。複数の呼び出しが同じ変数を共有するように変えてはならない

## 他の選択肢

- **`retry(n) { cause -> ... }`**: 待ち時間が固定で、判定が例外の種類だけを見るなら、こちらのほうが短い。判定ラムダの中で`delay`も使える
- **`for (attempt in 1..maxAttempts)`ループ**: Flowを知らないチームメンバーにはこちらのほうが馴染みがある。ただしループの外で「最後の失敗」を返すための変数を別に持つ必要がある
- **このパターン（`flow` + `retryWhen` + `single`）**: 終了条件・再試行の判定・待機が、判定関数の1か所にまとまる

## 関連ドキュメント

- [コルーチンとCancellationException、そしてRestControllerAdvice（韓国語）](/ko/dev/Kotlin/Coroutine/coroutine-cancellation-exception): dev/Kotlin/Coroutine/coroutine-cancellation-exception
- [Kotlinコルーチン: Deep Dive - 第10章 例外処理（韓国語）](/ko/study/etc/kotlin-coroutines-deep-dive-10-exception-handling): study/etc/kotlin-coroutines-deep-dive-10-exception-handling
- [Kotlin sealed完全攻略: sealed classとsealed interface（韓国語）](/ko/dev/Kotlin/sealed-class-and-interface): dev/Kotlin/sealed-class-and-interface
- [Kotlinコルーチン runBlocking vs coroutineScope（韓国語）](/ko/dev/Kotlin/Coroutine/kotlin-coroutine-run-blocking-vs-coroutine-scope): dev/Kotlin/Coroutine/kotlin-coroutine-run-blocking-vs-coroutine-scope
- [Asynchronous Flow](https://kotlinlang.org/docs/flow.html): kotlinlang.org
- [retryWhen APIドキュメント](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/retry-when.html): kotlinlang.org
- [runCatchingがCancellationExceptionを飲み込む問題](https://github.com/Kotlin/kotlinx.coroutines/issues/1814): github.com/Kotlin/kotlinx.coroutines
