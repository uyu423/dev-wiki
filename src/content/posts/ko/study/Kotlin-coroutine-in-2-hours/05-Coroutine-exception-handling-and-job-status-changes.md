---
title: "코틀린 코루틴 05: 예외 처리와 Job 상태 변화"
description: "루트 코루틴에서 launch와 async의 예외가 어떻게 다르게 터지는지, 부모에게 전파하지 않는 방법과 처리 방법을 다룬다."
createdAt: 2024-07-21T17:13:28.902Z
updatedAt: 2026-02-17T10:10:38.307Z
tags: ["study","kotlin","coroutine"]
series: { id: "kotlin-coroutine-in-2-hours", order: 5 }
---

- [04. 코루틴의 취소](/ko/study/Kotlin-coroutine-in-2-hours/04-Coroutine-cancellation): 04-Coroutine-cancellation

## 루트 코루틴

- 가장 최상단에 있는 코루틴을 루트 코루틴이라고 한다.

### 새로운 루트 코루틴을 만들려면?

- 아예 새로운 스코프에서 코루틴을 시작한다.

```kt
fun main(): Unit = runBlocking {
  val job1 = CoroutineScope(Dispatchers.Default).launch {
    // 새로운 루트 코루틴
    // ...
  }
  val job2 = CoroutineScope(Dispatchers.Default).launch {
    // ...
  }
  // 부모 스레드 종료되지 않도록
  delay(1000L)
}
```

## launch vs aync 예외

- `launch` 에서는 내부에서 Exception 을 던질 경우, 예외가 즉시 상위 코루틴에 잔파됨
- `async` 에서는 내부에서 Exception 을 던져도, 예외가 발생하지 않음
  - `async.await()` 하는 시점에 예외가 터짐
- `launch`, `async` 모두 `CoroutineStart.LAZY` 상태라면 `start` 해야 예외가 qkftodgka

```kt
fun main(): Unit = runBlocking {
  val job1 = CoroutineScope(Dispatchers.Default).launch {
		throw IllegalArgumentException() // 이건 바로 터짐
  }
  val job2 = CoroutineScope(Dispatchers.Default).async {
		throw IllegalArgumentException()
  }
  
  delay(1000L)
  job2.await() // 얘는 여기서 터짐
}
```

- 아래 코드는 `async` 를 발생시켰지만 예외가 즉시 발생
  - 근본적인 차이는 CoroutineScope 와 같이 새로운 루트 코루틴 내에서 예외가 발생할 경우 전파되지 않지만
  - 부모/자식 코루틴으로 만들어진 하위 코루틴에서는 예외가 부모 코루틴으로 전파됨

```kt
fun main(): Unit = runBlocking {
  val job2 = async {
		throw IllegalArgumentException()
  }
  
  delay(1000L)
  job2.await() // 여기서 터짐
}
```

### 자식 코루틴의 예외를 부모에게 전파하고 싶지 않다면?

- `SupervisorJob()`
  - 아래 코드는 예외가 부모 코루틴으로 전파되지 않음

```kt
fun main(): Unit = runBlocking {
  val job = async(SupervisorJob()) {
      throw IllegalArgumentException()
  }
}
```

## 예외를 다루는 방법

- 직관적인 `try - catch - finally`
- `CoroutineExceptionHandler`
  - `try - catch - finally` 와 다르게 **예외 발생 이후** 에러 로깅 / 에러 메시지 전송 등에 활용
  
```kt
val exceptionHandler = CoroutineExceptionHandler { 
	context, // 코루틴 구성 요소
	throwable -> println("Exception") // 발생한 예외 처리
}
```

```kt
fun main(): Unit = runBlocking {
  val exceptionHandler = CoroutineExceptionHandler { _, _ -> 
    println("Exception")
  }
  
  // try-catch 없어도 예외를 처리할 수 있음
  val job = CoroutineScope(Displathers.Default).launch(exceptionHandler) {
    throw IllegalArgumentException()
  }
}
```

> [!WARNING]
> **CoroutineExceptionHandler 주의 사항**
> 
> \- `launch` 에만 적용 가능하고, 부모 코루틴이 있으면 동작하지 않음\
> \- 루트(최상단) 코루틴에서 공통 에러 처리에 사용할 수 있을 듯?

## 참고

- [코루틴 취소](/ko/study/Kotlin-coroutine-in-2-hours/04-Coroutine-cancellation)도 `CancellationException` 을 던지는데, 일반적인 예외와의 차이점?
  - 코루틴 자체적으로 처리
    - 발생한 예외가 `CancellationException` 인 경우 **취소**로 간주하고 부모 코루틴에게 전파되지 않음
    - 그 외 다른 예외는 **실패**로 간주하고 항상 부모 코루틴에게 전파됨
    - (실제로는 둘 다 "취소됨" 상태로 관리됨. 부모에게 전파하냐 안하냐 차이만 있음)
  - Job의 Lift Cycle

```mermaid
stateDiagram-v2
    [*] --> NEW
    NEW --> ACTIVE
    ACTIVE --> COMPLETING
    COMPLETING --> COMPLETED
    ACTIVE --> CANCELLING : 예외 발생!
    COMPLETING --> CANCELLING : 예외 발생!
    CANCELLING --> CANCELLED
```

- COMPLETING, COMPLETED 로 나누어진 이유?
  - 06강에서 진행

> - **루트 코루틴**: 가장 상위에 있는 코루틴으로, 새로운 `CoroutineScope`를 사용하여 생성된다. 루트 코루틴은 상위 코루틴이 없기 때문에 예외가 전파되지 않는다.
> - **SupervisorJob**: 자식 코루틴의 실패가 부모 코루틴에 영향을 미치지 않도록 하는 특별한 Job. 예외가 발생해도 다른 자식 코루틴들은 영향을 받지 않으며, 부모 코루틴도 취소되지 않는다.
> - **CoroutineExceptionHandler의 한계**: `CoroutineExceptionHandler`는 `launch` 코루틴 빌더에서만 사용할 수 있으며, `async`와 함께 사용할 수 없다. 이는 `async`의 결과를 `Deferred`를 통해 처리하기 때문이다. 예외 처리를 위해 `async`에서는 `try-catch`를 사용해야 한다.

- [06. Structured Concurrency](/ko/study/Kotlin-coroutine-in-2-hours/06-Structured-Concurrency): 06-Structured-Concurrency
