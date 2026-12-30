---
title: "코틀린 코루틴 Deep Dive 10장: 예외 처리"
description: "잡히지 않는 예외는 부모와 자식 양쪽으로 퍼져 코루틴을 취소시킨다. SupervisorJob, supervisorScope, 예외 핸들러로 다룬다."
createdAt: 2024-08-26T11:25:13.077Z
updatedAt: 2026-02-17T10:13:02.305Z
tags: ["study"]
---

- 잡히지 않는 예외가 발생하면 프로그램이 종료되는 것 처럼, 코루틴도 잡히지 않는 예외가 발생하면 종료됨
- 일반적인 스레드 예외와 차이:
  - 예외 발생시 코루틴 빌더는 부모 코루틴도 취소시키며, 취소된 부모는 자식 코루틴까지 모두 취소시킨다.
  
```kt
fun main(): Unit = runBlocking {
  launch {
    launch {
      delay(1000)
      throw Error("Some error")
    }
    
    launch {
      delay(2000)
      println("Will not be printed")
    }
    
    launch {
      delay(500)
      println("Will be printed")
    }
  }
}
```

- 예외는 자식에서 부모로 전파되며, 부모가 취소되면 자식도 취소되기 때문에 쌍방으로 전파됨
- **예외 전파가 정지되지 않으면 구조상 모든 코루틴이 취소됨** (p.114 그림)

## 코루틴 종료 멈추기

- 코루틴의 간의 상호작용은 잡을 통해서 일어나기 때문에, 코루틴 빌더 내부에서 새로운 코루틴 빌더를 try-catch 사용해 래핑하는건 도움이 안됨

```kt
fun main(): Unit = runBlocking {
  // 아래 try-catch 는 무시됨
  try {
    launch {
      delay(1000)
      throw Error("Some error")
    }
  } catch (e: Throwable) {
    println("Will not be printed")
  }
  
  launch {
    delay(2000)
    println("Will not be printed")
  }
}

// 결과는 아무것도 출력되지 않고 그냥 Exception
```

### SupervisorJob

- 부모 코루틴을 `SupervisorJob` 으로 사용하면, 자식에서 발생한 모든 예외를 무시할 수 있음 (p. 116 그림)

```kt
fun main(): Unit = runBlocking {
  val scope = CoroutineScope(SupervisorJob())
  
  scope.launch {
    delay(1000)
    throw Error("Some error")
  }
  
  scope.launch {
    delay(2000)
    println("Will be printed")
  }

  delay(3000)
}
```

> **실수 주의:** 자식 코루틴 하나가 있고, 부모 코루틴이 없는 잡은 일반 잡과 동일하게 동작함 (1)
> ```kt
> fun main(): Unit = runBlocking {
>   launch(SupervisorJob()) { // 1
>     launch {
>       delay(1000)
> 	    throw Error("Some error")
>     }
>     
>     launch {
>       delay(2000)
>       println("Will not be printed")
>     }
>   }
>   
>   delay(3000)
> }
> 
> ```

- 하나의 코루틴이 취소되어도 다른 코루틴이 취소되지 않는다는 점에서, 같은 잡을 다수의 코루틴에서 컨텍스트로 사용하는 것이 좀 더 나은 방법

```kt
fun main(): Unit = runBlocking {
  val job = SupervisorJob()
  
  launch(job) {
    delay(1000)
    throw Error("Some error")
  }

  launch(job) {
    delay(2000)
    println("Will be printed")
  }
  
  job.join()
}
```

> **위 아래 코드의 차이가 뭔가요?**
> - 코루틴 취소의 전파 여부:
>   - **첫 번째 코드**에서는 내부 `launch` 블록에서 발생한 에러로 인해 동일한 상위 `launch` 블록 내의 다른 코루틴들도 취소됩니다. 따라서 두 번째 `launch` 블록의 출력이 발생하지 않습니다.
>   - **두 번째 코드**에서는 `SupervisorJob`이 두 `launch` 블록에 공유되기 때문에, 첫 번째 `launch`에서 예외가 발생하더라도 두 번째 `launch`에는 영향을 미치지 않습니다. 따라서 두 번째 `launch` 블록에서 메시지가 출력됩니다.

### supervisorScope

```kt
fun main(): Unit = runBlocking {
  supervisorScope {
    launch {
      delay(1000)
      throw Error("Some error")
    }

    launch {
      delay(2000)
      println("Will be printed")
    }
  }  
  delay(1000)
  println("Done")
}
```

- `supervisorScope` 로 코루틴 빌더를 래핑할 경우 다른 코루틴에서 발생한 예외를 무시하고 부모와의 연결을 유지함
- `supervisorScope`는 중단 함 수 일뿐이며, 중단 함수 본체를 래핑하는데 사용된다.
- `supervisorScope`를 사용하는 일반적인 방법은 서로 무관한 다수의 작업을 스코프 내에서 실행하는 것

```kt
suspend fun notifyAnalytics(actions: List<UserAction>) = supervisorScope {
  actions.forEach { action ->
    launch {
      notifyAnalytics(action) // ?
    }
  }
}
```

- `supervisorScope` 는 `withContext(SupervisorJob())` 으로 대체될 수 없다는 점에 주의

```kt
suspend fun sendNotifications(notifications: List<Notification>) = withContext(SupervisorJob()) {
  for (notification in notifications) {
    launch {
      client.send(notification)
    }
  } 
}
```

- 위 코드는 Job이 상속되지 않는 유일한 컨텍스트기 때문에 문제가 됨 (그림 p.120)
  - 코루틴은 각각 자신만의 잡을 가지고 있고, 잡을 다른 코루틴에 전달하여 부모 관계를 맺는다.
  - 여기서는 `SupervisorJob`이 `withContext` 의 부모가 된다.
  - 자식 코루틴에서 예외가 발생하면 `withContext` 로 전달이되며, `Job` 이 취소되고 다른 자식 코루틴까지 취소된 다음 예외가 던져진다.
  
## await

- 예외가 발생했을 때 `async` 코루틴 빌더는 `launch` 처럼 부모 코루틴을 종료하고, 부모와 관련있는 다른 코루틴 빌더도 종료시킨다.

```kt
class MyException: Throwable()

suspend fun main() = supervisorScope {
  val str1 = async<String> {
    delay(1000)
    throw MyException()
  }
  
  val str2 = async {
    delay(2000)
    "Text2"
  }
  
  try {
    println(str1.await())
  } catch (e: MyException) {
    println(e)
  }
  
  println(str2.await())
}

// MyException
// Text2
```

- `supervisorScope` 안에서 실행되었기 때문에 str2 는 중단되지 않고, 끝까지 실행됨

## CacellationException 은 부모까지 전파되지 않는다.

- 예외가 `CancellationException` 을 상속받은 서브 클래스라면 예외가 부모로 전파되지 않는다.
  - 단지, 현재 코루틴을 취소시킬 뿐이다.
  - `CancellationException` 은 open class 기때문에 다른 클래스나 객체로 확장될 수 있음
  
```kt
object MyNonPropagatingException: CancellationException()

suspend fun main(): Unit = coroutineScope {
    launch { // 1
      launch { // 2
        delay(2000)
        println("Will not be printed")
      }
      throw MyNonPropagatingException // 3
    }
    launch { // 4
      delay(2000)
      println("Will be printed")
    }
}
// 2초 후 Will be printed
```

- 두 개의 코루틴이 1과 4의 빌더로 시작됨
- 3에서 `CancellationException` 하위 클래스인 `MyNonPropagatingException` 터짐
- 예외는 1에서 시작된 `launch` 에서 잡힘
  - 1에서 시작된 코루틴은 자기 자신을 취소하고, 2에서 정의된 빌더로 만들어진 자식 코루틴 역시 취소시킴
  - 하지만 4에서 시작된 두 번째 `launch` 는 영향을 받지않고, 문구를 출력함
  
## 코루틴 예외 핸들러

- `CoroutineExceptionHandler` 컨텍스트를 사용하면 예외를 처리하는 기본 행동을 정의할 수 있음
- 예외 전파를 중단 시키지는 않지만, 예외가 터졌을 때 해야할 것들(ex. 로깅) 을 정의할 수 있음

```kt
fun main(): Unit = runBlocking {
  val handler = CoroutineExceptionHandler { ctx, exception ->
    println("Caught $exception")
  }
  val scope = CoroutineScope(SupervisorJob() + handler)
  
  scope.launch {
    delay(1000)
    throw Error("Some Error")
  }
  
  scope.launch {
    delay(2000)
    println("Will be printed")
  }
}
// 에러 로그와 "Will be printed" 모두 출력
```
