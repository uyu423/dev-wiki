---
title: "코틀린 코루틴 06: Structured Concurrency"
description: "자식 코루틴에서 예외가 나면 부모로 전파되고 다른 자식도 취소된다. COMPLETING과 COMPLETED가 나뉜 이유도 설명한다."
createdAt: 2024-07-22T02:27:37.227Z
updatedAt: 2026-02-17T10:10:40.290Z
tags: ["study","coroutine","kotlin"]
series: { id: "kotlin-coroutine-in-2-hours", order: 6 }
---

- [05. 코루틴의 예외 처리와 Job의 상태 변화](/ko/study/Kotlin-coroutine-in-2-hours/05-Coroutine-exception-handling-and-job-status-changes): 05-Coroutine-exception-handling-and-job-status-changes

(위의 이전 장에 이어서...)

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

- `COMPLETING`, `COMPLETED` 나누어진 이유?
  - COMPLETING 상태에서 자식 코루틴 완료를 기다려야하기 때문
  	- 자식 코루틴에서 예외가 발생하면 COMPLETING 상태에서 예외를 던져줘야함

### 자식 코루틴을 기다리다가 예외가 발생하면?

- 예외가 부모로 전파되고, 다른 자식 코루틴에게 취소 요청을 보내게됨
- 아래 코드에서 "Yeah" 는 출력되지 않음

```kt
fun main(): Unit = runBlocking {
  launch {
    delay(600L)
    println("Yeah")
  }
  
  launch {
    delay(300L)
		throw IllegalStateException()
  }
}
```

- 부모/자식 관계 코루틴이 한 몸 처럼 움직이고, 이걸 `Structured Concurrency` 라고 함

> **코틀린 공식 문서**
> 
> - Structured Concurrecny는 수많은 코루틴이 유실되거나 누수되지 않도록 보장한다.
> - Structured Concurrency는 코드 내의 에러가 유실되지 않고 적절히 보고될 수 있도록 보장한다.

- [Structured concurrency](https://kotlinlang.org/docs/coroutines-basics.html#structured-concurrency): kotlinlang.org

## 총정리

- 자식 코루틴에서 예외가 발생할 경우, Structured Concurrency에 의해 부모 코루틴이 취소되고, 부모 코루틴의 다른 자식 코루틴들도 취소된다.
- 다만, `CancellationException`은 정상적인 취소로 간주되어 부모 코루틴에게 전파되지 않는다. 
  - 부모 코루틴의 다른 자식 코루틴도 취소되지 않음

> - **CancellationException**: 이 예외는 코루틴이 정상적으로 취소되었음을 나타내며, 다른 예외와 다르게 부모 코루틴을 취소시키지 않는다. 따라서, 부모 코루틴이 다른 자식 코루틴을 계속 실행할 수 있다.
> - **Structured Concurrency**: 코루틴의 생명주기와 에러 처리를 체계적으로 관리하여, 자식 코루틴의 실행 상태가 부모 코루틴의 상태와 연결되도록 하는 개념. 이는 코루틴의 실행 흐름을 명확하게 유지하고, 예외가 발생했을 때 적절히 처리되도록 돕는다.
> - **부모 코루틴과 자식 코루틴의 관계**: 부모 코루틴이 취소되면 모든 자식 코루틴도 취소된다. 반대로, 자식 코루틴에서 예외가 발생하면 부모 코루틴이 취소되며 다른 자식 코루틴들도 취소된다. 이는 자식 코루틴의 작업 상태가 부모 코루틴에 의해 관리된다는 것을 의미한다.

- [07. CoroutineScopre와 CoroutineContext](/ko/study/Kotlin-coroutine-in-2-hours/07-CoroutineScope-and-CoroutineContext): 07-CoroutineScope-and-CoroutineContext
