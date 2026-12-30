---
title: "코틀린 코루틴 04: 코루틴의 취소"
description: "컴퓨팅 자원을 아끼려면 취소해야 하고, 코루틴도 취소에 협조해야 한다. delay()나 yield()에서 취소를 확인하는 원리를 본다."
createdAt: 2024-07-21T17:12:17.694Z
updatedAt: 2024-07-30T09:44:12.599Z
tags: ["study","coroutine","kotlin"]
series: { id: "kotlin-coroutine-in-2-hours", order: 4 }
---

- [03. 코루틴 빌더와 Job](/ko/study/Kotlin-coroutine-in-2-hours/03-Coroutine-Builder-and-Job): 03-Coroutine-Builder-and-Job

---

- 필요하지 않은 코루틴을 적절히 취소해 컴퓨팅 자원을 아껴야 한다.
- 적절히 취소하지 않으면, 코루틴이 컴퓨팅 리소스를 계속 점유하기 때문에 효율적인 리소스 관리를 위해 중요
- 코루틴을 취소하려면, 코루틴도 취소에 협조해줘야한다.

## 코루틴이 취소에 협조?

- **1** 코루틴 내에 `delay()`, `yield()` 같은 `kotlinx.coroutines` 패키지의 `suspend fun` 을 사용했다면 해당 함수가 실행되는 시점에 취소 여부를 체크하여 협조한다.
  - `delay(n)` 의 경우 상위 스코프에서 먼저 해당 취소하려는 코틀린이 완료될 수 있음에 주의
- **2** 코루틴 스스로가 본인의 상태를 확인해서 취소 요청을 받았을 때 `CancellationException` 을 던지면 취소할 수 있다.
  - 코루틴 내부에서 `kotlinx.coroutines` 패키지 `suspend fun` 을 사용하지 않았어도 취소될 수 있음
  
```kt
val job = launch(Dispatchers.Default) {
  // ...
  // in 코루틴 스코프 (다른 스레드)
  if (isActive) { // isActive 는 kotlinx.coroutines 패키지
    throw CancellationException()
  }
}

// 코루틴 외부
job.cancel();
```

- 같은 스레드에서 돌릴 경우 `job.cancel()` 이 실행되기 전에 job 이 모두 완료되어버리기 때문에 효과 없음
- launch 에 `Dispatchers.Default` 를 전달하면 다른 스레드에서 코루틴을 실행할 수 있음
- `isActive`로 현재 코루틴이 활성화 되어 있는지 체크 가능 = 현재의 코틀린 스코프가 취소 요청을 받았는지 체크 가능
  
## 사실 delay() 같은 함수도..

- 내부에서는 CancellationException 을 체크해서 취소를 하고 있다.
- 그래서 CancellationException 을 다른데서 잡아 먹어버리면 취소가 안될 수 있음

## 참고

> - **코루틴의 취소는 협조적이다**: 코루틴은 취소 요청을 받았을 때 즉시 종료되는 것이 아니라, 자신이 취소 가능 상태인지 확인하고 `CancellationException`을 던져 종료된다. 이는 협조적 취소(cooperative cancellation)라고 불린다.
> - **withContext 블록**: `withContext` 블록 내에서도 `CancellationException`이 발생하면 해당 블록이 취소된다. 이는 `withContext` 블록이 코루틴 컨텍스트를 변경하여 실행하는 구조이기 때문이다.
> 
> ```kt
> suspend fun main() {
>     val job = Job()
>     val scope = CoroutineScope(Dispatchers.Default + job)
> 
>     scope.launch {
>         withContext(Dispatchers.IO) {
>             try {
>                 delay(Long.MAX_VALUE)
>             } catch (e: CancellationException) {
>                 println("Cancelled")
>             }
>         }
>     }
> 
>     delay(1000L)
>     job.cancel() // withContext 블록 내 코루틴도 취소됨
> }
> ```
> 
> - **취소된 코루틴에서의 자원 해제**: 코루틴이 취소될 때, 필요한 자원 해제를 위해 `finally` 블록을 사용할 수 있다. 이 블록 내에서 자원을 정리하고 종료할 수 있다.
> 
> ```kt
> val job = launch {
>     try {
>         // 코루틴 작업
>     } finally {
>         // 자원 해제
>     }
> }
> 
> job.cancel()
> ```
> 
> - **ensureActive()**: 코루틴 내부에서 현재 코루틴이 활성화 상태인지 확인하고, 활성화되지 않았으면 `CancellationException`을 던지는 함수.
> 
> ```kt
> val job = launch(Dispatchers.Default) {
>     while (isActive) {
>         // 코루틴 작업
>         ensureActive() // 활성화 상태 확인
>     }
> }
> ```

- [05. 코루틴의 예외 처리와 Job의 상태 변화](/ko/study/Kotlin-coroutine-in-2-hours/05-Coroutine-exception-handling-and-job-status-changes): 05-Coroutine-exception-handling-and-job-status-changes
