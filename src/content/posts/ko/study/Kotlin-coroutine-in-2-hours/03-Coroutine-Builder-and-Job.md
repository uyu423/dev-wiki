---
title: "코틀린 코루틴 03: 코루틴 빌더와 Job"
description: "runBlocking, launch, async로 코루틴을 만드는 방법과 각각의 반환 값, Job 객체로 코루틴을 제어하는 법을 정리했다."
createdAt: 2024-07-21T16:44:17.567Z
updatedAt: 2026-02-17T10:10:34.293Z
tags: ["coroutine","kotlin","study"]
series: { id: "kotlin-coroutine-in-2-hours", order: 3 }
---

- [02. 스레드와 코루틴](/ko/study/Kotlin-coroutine-in-2-hours/02-Thread-and-Coroutines): 02-Thread-and-Coroutines

## 코틀린을 만드는 몇 가지 방법

- 코루틴을 만들 수 있는 친구들이 코루틴 빌더다.

### runBlocking

- 새로운 코루틴을 만든다.
- 스레드를 blocking 시킨다.
  - 그러므로 코루틴을 만들 떄마다 쓰는게 아니라 프로그램 최초 진입시에만 사용하거나 (main 함수) 테스트 코드에서만 사용하는 것이 좋다.

### launch

- 반환 값이 없는 코드를 실행
- 사실은 반환 값이 있는데, 함수의 결과가 아니다.
  - 반환 값은 코루틴을 제어할 할 수 있는 객체 Job을 반환한다.

> **Job 객체**
> 
> ```kt
> val job = launch(start = CoroutineStart.LAZY) {
>   // ...
> }
> 
> delay(1000L)
> job.start() // start 하지 않으면 코루틴이 시작되지 않음
> 
> ```
> 
> ```kt
> job.cancel() // 돌던 job 을 취소시킴
> ```
> 
> ```kt
> val job1 = launch {
>   // ...
>   delay(1000)
>   // ...
> }
> job1.join()
> 
> val job2 = launch {
>   // ...
>   delay(1000)
>   // ...
> }
> ```
> 
> - `join()` 이 없었다면 전체 수행시간을 1초 내외지만 (job1, job2가 거의 동시에 실행되므로)
> - `join()` 이 있다면 job1 이 끝날 때 까지 대기했다가 job2 를 실행한다.
> 
> **객체 활용 정리**
> 
> - `start()`: 시작 신호
> - `cancel()`: 취소 신호
> - `join()`: 코루틴이 완료될 떄까지 blocking

### async

- launch 와 거의 유사함
- 차이점은 결과를 반환함
  - 하지만 결과 값을 바로 반환하지 않고 `Deferred` 객체를 반환함

```kt
val job: Deferred = async {
  3 + 5
}
val result = job.await() // 8
```

> **Deffered**
>
> - `Job` 객체를 상속 받았기 때문에 동일한 기능들이 있음
>   - start(), cancel(), join()
> - `await()` 가 추가로 있음
>   - async 의 결과를 가져오는 함수

- async 를 잘 활용하면 **여러 API 를 동시에 호출하여 소요시간을 최소화**할 수 있다.
  - async 의 최대 장점은 callback을 이용하지 않고, **동기 방식**으로 코드를 작성할 수 있다.

```kt
fun main(): Unit = runBlocking {
  val time = measureTimeMillis {
    val job1 = async { apiCall() }
    val job2 = async { apiCall() }
  
    println(job1.await() + job2.await())
  }
  
  println(time) // 1049ms
}


suspend fun apiCall(): Int {
  delay(1000L)
  return 1
}
```

> [!WARNING]
> **주의 사항**
> 
> `CoroutineStart.LAZY` 옵션을 사용할 경우 `await()` 함수를 호출했을 때 계산 결과를 계속 기다리게된다.

## 참고

> **전통적인 동기식 방식**
> 
> ```mermaid
> sequenceDiagram
>     participant MainThread
>     participant APICall1
>     participant APICall2
>     participant APICall3
> 
>     MainThread->>APICall1: Start API Call 1
>     Note right of APICall1: API Call 1 processing...
>     APICall1-->>MainThread: API Call 1 complete
> 
>     MainThread->>APICall2: Start API Call 2
>     Note right of APICall2: API Call 2 processing...
>     APICall2-->>MainThread: API Call 2 complete
> 
>     MainThread->>APICall3: Start API Call 3
>     Note right of APICall3: API Call 3 processing...
>     APICall3-->>MainThread: API Call 3 complete
>     
>     Note over MainThread: All API calls completed sequentially
> ```
> 
> **코루틴 async 를 사용했을 때**
> 
> ```mermaid
> sequenceDiagram
>     participant MainThread
>     participant APICall1
>     participant APICall2
>     participant APICall3
> 
>     MainThread->>APICall1: Start API Call 1
>     Note right of APICall1: API Call 1 processing...
>     MainThread->>APICall2: Start API Call 2
>     Note right of APICall2: API Call 2 processing...
>     MainThread->>APICall3: Start API Call 3
>     Note right of APICall3: API Call 3 processing...
>     
>     APICall1-->>MainThread: API Call 1 complete
>     APICall2-->>MainThread: API Call 2 complete
>     APICall3-->>MainThread: API Call 3 complete
>     
>     Note over MainThread: All API calls completed asynchronously
> ```

> - **runBlocking의 사용**: `runBlocking`은 코루틴 스코프를 만들고, 이 스코프 내에서 실행되는 모든 코루틴이 완료될 때까지 현재 스레드를 차단합니다. 이는 주로 메인 함수나 테스트 코드에서 사용됩니다. 프로덕션 코드에서는 `runBlocking`을 남용하지 않는 것이 좋습니다.
> - **Job 객체**: 코루틴의 생명주기를 제어할 수 있는 핸들러 역할을 합니다. 이를 통해 코루틴을 시작(start), 취소(cancel), 대기(join)할 수 있습니다.
> - **CoroutineStart.LAZY**: 코루틴을 지연 시작합니다. 즉, `start` 메서드를 호출하거나 `await` 또는 `join`이 호출될 때까지 시작되지 않습니다.
> - **비동기 API 호출**: `async`를 사용하여 비동기적으로 여러 API를 호출하고, 결과를 기다리지 않고 다음 작업을 수행할 수 있습니다. 이는 I/O 작업의 효율성을 높이는 데 유용합니다.
> - **코루틴 컨텍스트와 디스패처**: 코루틴은 컨텍스트와 디스패처를 통해 실행되는 스레드를 결정합니다. 예를 들어, `Dispatchers.IO`는 I/O 작업을 위한 디스패처이고, `Dispatchers.Main`은 UI 작업을 위한 디스패처입니다. 이후에 다룸

- [04. 코루틴의 취소](/ko/study/Kotlin-coroutine-in-2-hours/04-Coroutine-cancellation): 04-Coroutine-cancellation
