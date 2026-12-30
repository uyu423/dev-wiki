---
title: "Cómo crear reintentos con número de intentos garantizado usando retryWhen de Kotlin Flow"
description: "Explica el patrón flow, retryWhen y single, junto con Result.fold, para reintentar una llamada suspend con un número de intentos garantizado, e incluye el conocimiento previo, diagramas por escenario y una prueba."
createdAt: 2026-09-29T13:59:42.068Z
updatedAt: 2026-09-29T13:59:43.307Z
tags: ["flow","kotlin","coroutines","retrywhen","retry","cold-flow"]
---

> [!NOTE]
> Este artículo explica cómo usar `retryWhen` de Kotlin Flow para crear **reintentos con un número de intentos garantizado**. El patrón envuelve una llamada suspend de un solo disparo con `flow { } → retryWhen { } → single()` y separa éxito y fallo con `Result.fold`. Reúne el conocimiento previo que necesita un desarrollador que se acerca a Flow por primera vez para leer o escribir este patrón, y resume el comportamiento por escenario en diagramas.

> [!TIP]
> Base: Kotlin 2.0.0, kotlinx.coroutines **1.8.1** (verificado en 2026-09). El código de la librería citado en el texto se copió del código fuente de la versión 1.8.1, y el ejemplo se compiló en esa versión y se ejecutó con 10 escenarios para comprobarlo.

## El problema que resuelve este patrón

Hay una función suspend que llama a una API HTTP externa. Si el fallo es transitorio (503, conexión cortada), se quiere volver a intentar. Las condiciones son tres.

- Quien llama decide el número de reintentos
- El tiempo de espera depende de la respuesta. Ante un 503, se espera lo que indique el encabezado `Retry-After`
- Pase lo que pase, la operación debe terminar sin superar el número de intentos establecido

También se puede usar un `while (true)` con varias condiciones de salida. Pero basta con borrar por error una sola condición de salida para obtener un bucle que nunca termina. El patrón siguiente concentra la condición de terminación en un único lugar: la comparación del número de intentos.

## Código de ejemplo

Supongamos un servicio que llama a una API de pronóstico del tiempo. En lugar de un cliente HTTP real, se usa una interfaz.

```kotlin
data class Forecast(val city: String, val summary: String)

// Excepción que lanza el cliente al recibir una respuesta 4xx o 5xx
class HttpStatusException(val status: Int, val retryAfterSeconds: Long?) : RuntimeException("HTTP $status")

interface ForecastApi {
    // Lanza IOException si no se recibe ninguna respuesta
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

Si se reintenta y cuánto se espera se decide según el estado de la respuesta.

```kotlin
private const val MAX_RETRY_AFTER_SECONDS = 25L

// Devuelve los segundos de espera si se puede reintentar, o null si no
fun retryDelaySeconds(e: HttpStatusException): Long? {
    return when (e.status) {
        503 -> (e.retryAfterSeconds ?: 0L).coerceAtMost(MAX_RETRY_AFTER_SECONDS)
        502 -> 0L
        else -> null
    }
}
```

Esta es la función principal.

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

`runCatchingCancellable` no es una función de la biblioteca estándar. Es un helper que suele definirse a mano para evitar que el `runCatching` estándar se trague incluso `CancellationException` ([kotlinx.coroutines#1814](https://github.com/Kotlin/kotlinx.coroutines/issues/1814)).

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

## Vista general del flujo

```mermaid
graph TD
    A["Llamada a fetchForecast<br/>attempts = 0"] --> B["single inicia la recolección"]
    B --> C["Se ejecuta el bloque flow<br/>attempts++"]
    C --> D{"Resultado de api.fetch"}
    D -->|respuesta recibida| E["emit"]
    E --> F["single devuelve 1 valor"]
    F --> G["fold onSuccess<br/>Success"]
    D -->|excepción| H["Función de decisión de retryWhen"]
    H --> I{"retriedCount + 1 >= maxAttempts"}
    I -->|sí| X["false: lanza la excepción original tal cual"]
    I -->|no| J{"¿Se puede reintentar?"}
    J -->|no| X
    J -->|sí| K["true tras delay"]
    K --> C
    X --> L["runCatchingCancellable lo recibe<br/>como Result.failure"]
    L --> M{"fold onFailure<br/>¿es HttpStatusException?"}
    M -->|sí| N["Failure"]
    M -->|no| O["Se propaga la excepción"]
```

Hay dos puntos clave.

- **Quien reintenta es `retryWhen`.** Si la función de decisión devuelve `true`, `retryWhen` vuelve a recolectar el flow de arriba desde el principio. Por eso el bloque `flow { }` se ejecuta una vez más.
- **La condición de fin es el número de intentos.** Cuando `retriedCount + 1 >= maxAttempts`, la función de decisión devuelve siempre `false`. Por eso el número de llamadas nunca supera `maxAttempts`.

## Conocimiento previo 1. Un Flow se ejecuta desde el principio cada vez que se recolecta

El builder `flow { }` no ejecuta el bloque de inmediato. Lo ejecuta cuando alguien recolecta (`collect`), y si se recolecta de nuevo, ejecuta el bloque otra vez desde el principio. Un flow así se llama cold flow.

```kotlin
val numbers = flow {
    println("Inicio del bloque")
    emit(1)
}

numbers.collect { println(it) }   // "Inicio del bloque", 1
numbers.collect { println(it) }   // "Inicio del bloque", 1  ← el bloque se ejecuta de nuevo
```

Esta propiedad es la base del reintento. `retryWhen` no rebobina la llamada fallida. Solo **recolecta de nuevo** el flow de arriba. Al recolectar de nuevo, el bloque vuelve a ejecutarse desde el principio y el `api.fetch` que contiene se llama otra vez. Por la misma razón sube `attempts` en el ejemplo. No es `retryWhen` quien incrementa el contador: al volver a ejecutarse el bloque, se ejecuta otra vez `attempts++`.

Los operadores se dividen en intermedios y terminales. Un operador intermedio como `retryWhen` solo crea y devuelve un nuevo flow, sin ejecutar nada. Hay que llamar a un operador terminal como `single()` o `collect()` para que se ponga en marcha toda la cadena. En el ejemplo, quien realmente inicia la llamada es el `.single()` del final de la cadena.

## Conocimiento previo 2. retryWhen vuelve a recolectar mientras la función de decisión devuelva true

La implementación en kotlinx.coroutines 1.8.1 es corta. Se copia tal cual.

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

El comportamiento se resume en cinco puntos.

- Si el flow de arriba termina sin excepción, se sale del bucle
- Si el flow de arriba lanza una excepción, se llama a `predicate(cause, attempt)`; si devuelve `true`, se incrementa `attempt` en 1 y se vuelve a recolectar
- Si `predicate` devuelve `false`, se lanza la excepción original `cause` tal cual, sin envolverla
- `attempt` se cuenta desde 0 (vale 0 en el primer fallo)
- `predicate` es una función `suspend`, así que si espera con `delay` dentro y luego devuelve `true`, el resultado es "esperar y reintentar"

Hay dos tipos de excepción que `retryWhen` no captura. El `catchImpl` interno las lanza tal cual.

- **Excepciones que ocurren aguas abajo (downstream)** — excepciones lanzadas por `single()` o por el código del lado que recolecta
- **Excepciones de cancelación** — la `CancellationException` que se produce cuando se cancela una corrutina

Por eso, si se cancela la corrutina que llama, la cancelación se aplica de inmediato y no se intercepta como reintento. El `runCatchingCancellable` del ejemplo también vuelve a lanzar la excepción de cancelación, así que la cancelación nunca se convierte en un resultado `Failure` que quede tragado.

`retry(retries)` es un envoltorio delgado sobre `retryWhen`. En la implementación de 1.8.1 es una sola línea: `retryWhen { cause, attempt -> attempt < retries && predicate(cause) }`. El ejemplo usa `retryWhen` directamente porque el tiempo de espera cambia según el tipo de excepción y la respuesta.

> [!WARNING]
> El `attempt` de `retryWhen` y el `retries` de `retry(retries)` son el **número de reintentos**. El **número total de intentos** es ese valor más 1. Por eso el ejemplo compara `retriedCount + 1` con `maxAttempts`.

## Conocimiento previo 3. single() exige exactamente 1 valor

`single()` es un operador terminal. Recolecta el flow y devuelve un único valor. Según su KDoc, lanza `NoSuchElementException` si el flow está vacío e `IllegalArgumentException` si tiene dos o más elementos.

El bloque `flow { }` del ejemplo hace como máximo un `emit` por ejecución. Un intento fallido lanza la excepción antes del `emit`, así que no emite ningún valor. Por eso el valor que recibe `single()` es **la respuesta del último intento exitoso**. Si el flow de arriba termina finalmente con una excepción, `single()` también lanza esa excepción tal cual.

## Conocimiento previo 4. Result.fold separa éxito y fallo

`Result.fold(onSuccess, onFailure)` llama a `onSuccess` si hay éxito y a `onFailure` si hay fallo, y devuelve el valor que retorna la lambda llamada. Ambas lambdas son `inline`, así que si se hace `throw` dentro de `onFailure`, la excepción sale de la función tal cual.

El ejemplo usa esta propiedad para dividir las excepciones en dos grupos.

| Excepción con la que falló el último intento | Significado | Resultado |
|---|---|---|
| `HttpStatusException` | El servidor respondió 4xx o 5xx | Se devuelve como `Failure(status)` |
| `IOException` | No se recibió respuesta | Se propaga la excepción |
| Cualquier otra excepción | Fallo inesperado | Se propaga la excepción |
| `CancellationException` | Cancelación de la corrutina | `runCatchingCancellable` la vuelve a lanzar y la cancelación sigue su curso |

Si hubo respuesta pero fue un fallo, quien llama lo recibe como resultado y ramifica. Si no hubo respuesta alguna, se avisa con una excepción.

## Relación entre retriedCount y attempts

El `retriedCount` que recibe la función de decisión se cuenta desde 0. `attempts` sube de 1 en 1 cada vez que se ejecuta el bloque `flow { }`. En el momento en que se llama a la función de decisión, siempre se cumple `attempts = retriedCount + 1`. Con `maxAttempts = 2`, el recorrido es el siguiente.

| Momento | `attempts` | Final de requestId | `retriedCount` | `retriedCount + 1 >= 2` | Resultado |
|---|---:|---|---:|---|---|
| Falla la 1.ª llamada | 1 | `:1` | 0 | falso | Si es reintentable, se recolecta de nuevo |
| Falla la 2.ª llamada | 2 | `:2` | 1 | verdadero | `false`: se lanza la excepción tal cual |

La 3.ª llamada no ocurre. La terminación la decide la comparación del número de intentos, no una condición de salida dentro de un bucle.

## Comportamiento por escenario

### Se recibe 503, se reintenta y tiene éxito

```mermaid
sequenceDiagram
    participant S as fetchForecast
    participant W as retryWhen
    participant F as bloque flow
    participant A as ForecastApi
    S->>W: single inicia la recolección
    W->>F: recolecta, attempts=1
    F->>A: fetch forecast:Seoul:1
    A-->>F: HttpStatusException 503, Retry-After 7
    F-->>W: excepción
    W->>W: función de decisión cause, retriedCount=0
    Note over W: 0+1 >= 2 falso<br/>espera 7 segundos
    W->>W: true tras delay de 7 segundos
    W->>F: recolecta de nuevo, attempts=2
    F->>A: fetch forecast:Seoul:2
    A-->>F: Forecast
    F-->>S: emit, single devuelve el valor
    S->>S: fold onSuccess, Success attempts=2
```

El requestId de las dos solicitudes es distinto: `:1` y `:2`. Con este sufijo se pueden distinguir en los logs del servidor los reintentos de una misma llamada.

### Se agotan los reintentos y sigue el 503

```mermaid
sequenceDiagram
    participant S as fetchForecast
    participant W as retryWhen
    participant F as bloque flow
    participant A as ForecastApi
    W->>F: recolecta, attempts=1
    F->>A: fetch :1
    A-->>W: excepción 503
    W->>W: retriedCount=0, true tras esperar
    W->>F: recolecta de nuevo, attempts=2
    F->>A: fetch :2
    A-->>W: excepción 503
    W->>W: retriedCount=1, como 1+1 >= 2 devuelve false
    W-->>S: lanza la excepción 503 tal cual
    S->>S: Result.failure, fold onFailure
    S->>S: Failure status=503, attempts=2
```

Un fallo con respuesta no vuelve como excepción aunque falle hasta el final, sino como resultado `Failure`. Si `IOException` ocurre dos veces, sigue la misma ruta, pero en `fold` se bifurca y la excepción se propaga.

## Verificarlo con una prueba

Es una prueba escrita con JUnit 5 y AssertJ. `runTest` usa tiempo virtual, así que no espera realmente el `delay(7 segundos)`. Si se mide el tiempo virtual transcurrido con `testTimeSource`, la prueba falla cuando falta la lógica de espera.

```kotlin
class ForecastServiceTest {
    // API falsa que ejecuta en orden el comportamiento preparado para cada llamada
    private class ScriptedApi(private val steps: List<() -> Forecast>) : ForecastApi {
        private var calls = 0

        override suspend fun fetch(requestId: String, city: String): Forecast {
            return steps[calls++]()
        }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `ante un 503 espera lo indicado por Retry-After, reintenta y tiene éxito`() = runTest {
        // given: 1.º 503 (Retry-After 7), 2.º éxito
        val forecast = Forecast("Seoul", "Soleado")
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
> `testTimeSource` y `testScheduler.currentTime` son `@ExperimentalCoroutinesApi` en 1.8.1. Sin el opt-in, la compilación muestra una advertencia. Se añade solo a las pruebas que leen el tiempo virtual.

## Puntos que se confunden fácilmente

- **`attempts` sube cuando el bloque flow se ejecuta de nuevo.** No es un valor que incremente `retryWhen`
- **Si se devuelve `false`, la excepción original sale tal cual.** Como no se envuelve, en `fold` se puede separar el tipo con una comprobación `is`
- **La espera es un `delay` dentro de la función de decisión.** Es posible porque la función de decisión es `suspend`
- **La cancelación no queda atrapada ni en el reintento ni en la conversión de resultado.** `retryWhen` no la captura y `runCatchingCancellable` la vuelve a lanzar
- **Si se hace `emit` de un valor dos veces, `single()` lanza `IllegalArgumentException`.** Al modificar el bloque flow, hay que comprobar que solo haga un `emit`
- **La variable `attempts` se usa solo dentro de una llamada.** Como la cadena se ejecuta de forma secuencial, no hay acceso concurrente. No se debe cambiar para que varias llamadas compartan la misma variable

## Otras opciones

- **`retry(n) { cause -> ... }`**: si el tiempo de espera es fijo y la decisión solo mira el tipo de excepción, esta opción es más corta. También se puede usar `delay` dentro de la lambda de decisión
- **Bucle `for (attempt in 1..maxAttempts)`**: es más familiar para compañeros que no conocen Flow. Pero hace falta mantener aparte, fuera del bucle, una variable que devuelva el "último fallo"
- **Este patrón (`flow` + `retryWhen` + `single`)**: la condición de terminación, la decisión de reintentar y la espera quedan reunidas en un solo lugar, la función de decisión

## Documentos relacionados

- [Corrutinas y CancellationException, y RestControllerAdvice (coreano)](/ko/dev/Kotlin/Coroutine/coroutine-cancellation-exception): dev/Kotlin/Coroutine/coroutine-cancellation-exception
- [Kotlin Coroutines: Deep Dive - Capítulo 10. Manejo de excepciones (coreano)](/ko/study/etc/kotlin-coroutines-deep-dive-10-exception-handling): study/etc/kotlin-coroutines-deep-dive-10-exception-handling
- [Dominar sealed en Kotlin: sealed class y sealed interface (coreano)](/ko/dev/Kotlin/sealed-class-and-interface): dev/Kotlin/sealed-class-and-interface
- [Corrutinas de Kotlin: runBlocking vs coroutineScope (coreano)](/ko/dev/Kotlin/Coroutine/kotlin-coroutine-run-blocking-vs-coroutine-scope): dev/Kotlin/Coroutine/kotlin-coroutine-run-blocking-vs-coroutine-scope
- [Asynchronous Flow](https://kotlinlang.org/docs/flow.html): kotlinlang.org
- [Documentación de la API de retryWhen](https://kotlinlang.org/api/kotlinx.coroutines/kotlinx-coroutines-core/kotlinx.coroutines.flow/retry-when.html): kotlinlang.org
- [El problema de runCatching que se traga CancellationException](https://github.com/Kotlin/kotlinx.coroutines/issues/1814): github.com/Kotlin/kotlinx.coroutines
