---
title: "Incluso las lecturas secondaryPreferred de MongoDB se bloquean con StaleConfig en un shard cuyo primary está detenido"
description: "En un clúster fragmentado, el secondary recibe la lista de propiedad (metadatos de enrutamiento) vía escrituras de su primary. Si este se detiene, un secondary reiniciado rechaza leer con StaleConfig."
createdAt: 2026-11-05T05:08:10.612Z
updatedAt: 2026-11-05T05:08:12.780Z
tags: ["replica-set","sharding","mongodb","orphan-document","staleconfig","read-preference"]
---

Este es el artículo 6 (el último) de la serie sobre la ruta de escritura en clústeres fragmentados de MongoDB.

> [!NOTE]
> **Pregunta que responde este artículo**: si se desvían las lecturas a los secondary con `secondaryPreferred`, ¿las consultas siguen siendo seguras mientras el primary está detenido? La conclusión, por adelantado: no lo son. En un clúster fragmentado, el secondary recibe la lista de propiedad (metadatos de enrutamiento), que indica "qué datos pertenecen a qué shard", a través de escrituras de su propio primary. Por eso, un secondary reiniciado en un shard cuyo primary no puede escribir no logra recibir la lista de propiedad y rechaza las lecturas con `StaleConfig`.\
> **Versión de referencia**: MongoDB 4.2 (etiqueta de código fuente `r4.2.12`). No se verificaron las versiones más recientes.

## Contexto 1: migración de chunks y documentos huérfanos

Un clúster fragmentado divide la colección en chunks, que son intervalos de la shard key, y los reparte entre varios shards. El balancer mueve chunks para igualar la cantidad de datos entre shards. El orden de la migración es "copiar al shard nuevo → transferir la propiedad → borrar del shard antiguo".

Hasta que termina el borrado final, en el shard antiguo quedan documentos cuya propiedad ya se transfirió. A estos documentos se les llama documentos huérfanos (orphan). Por ejemplo, supongamos que el chunk que contiene el documento X de la colección `store_inventory` se movió de shardA a shardB. El estado en cada momento es el siguiente.

| Momento | shardA | shardB | Propietario |
|---|---|---|---|
| Antes de la migración | X | Ninguno | shardA |
| Tras copiar, antes de borrar | X (huérfano) | X | shardB |
| Tras borrar | Ninguno | X | shardB |

Si en el momento intermedio llega una consulta que pregunta a todos los shards, X está en los dos shards. Si cada shard lo devuelve sin comprobar la propiedad, X aparece dos veces en la respuesta. Por eso, antes de responder, el shard tiene que comprobar "¿este documento es mío?" y filtrar los documentos huérfanos.

## Contexto 2: la comprobación de shard version

Para filtrar, el nodo tiene que tener la lista de propiedad. La lista de propiedad es la información que dice "qué chunk pertenece a qué shard". El nodo guarda en memoria la lista de propiedad y su versión. Así se relaciona con la terminología de MongoDB.

- Lista de propiedad: en la terminología de MongoDB son los metadatos de enrutamiento (routing metadata). El código fuente de 4.2 llama metadatos de filtrado (filtering metadata) a la lista de propiedad que el nodo del shard tiene en memoria.
- Versión de la lista de propiedad: es la shard version.

De aquí en adelante, este artículo solo usa el nombre lista de propiedad.

Cuando mongos envía una lectura a un shard, adjunta la shard version que conoce. El nodo que la recibe la compara con su propia versión (`collection_sharding_state.cpp:201-278`). Las notas de la versión 3.6 dicen que no solo el primary, sino también los secondary mantienen los metadatos de chunks, para que las lecturas en secondary no devuelvan documentos huérfanos.

> "Starting in 3.6, all members of a shard replica set, not just the primary, maintain the metadata regarding chunk metadata."

La comprobación tiene tres resultados.

| Estado del nodo | Qué hace el nodo |
|---|---|
| La versión coincide con la de mongos | Lee, filtra los documentos huérfanos y responde |
| La versión es distinta | Rechaza. El lado desactualizado recibe la lista de propiedad más reciente |
| No hay lista de propiedad (UNKNOWN) | Rechaza y va a buscar la lista de propiedad |

El error que se usa al rechazar es `StaleConfig`. El código es 13388 (`error_codes.err:319`). El código fuente llama UNKNOWN al estado sin lista de propiedad y lo define así (`collection_sharding_runtime.h:85-86`).

> "all attempts to check for shard version match will fail with StaleConfig errors in order to trigger an update."

Es decir, `StaleConfig` es la señal de "mi lista de propiedad está desactualizada o no existe, así que la recibo de nuevo y lo intentamos otra vez". Normalmente la actualización termina enseguida y mongos reintenta, así que la aplicación no ve este error.

## Cómo recibe el secondary una lista de propiedad nueva

El primary y el secondary reciben la lista de propiedad por caminos distintos. El primary la recibe directamente del config server. El secondary no pregunta al config server: pasa por su propio primary. El orden en el código fuente de 4.2 es el siguiente (`shard_server_catalog_cache_loader.cpp:268-290, 428-431, 585-591`).

1. El secondary envía a su primary el comando `_flushRoutingTableCacheUpdates`. El código fuente envía este comando con su nombre antiguo, `forceRoutingTableRefresh`. El nombre antiguo es un alias por compatibilidad con 3.6.0 (`flush_routing_table_cache_updates_command.cpp:60-63`). El límite de tiempo es de 30 segundos (`Seconds{30}`).
2. El primary recibe la lista de propiedad más reciente del config server y la escribe en sus colecciones `config.cache.*`.
3. El secondary espera a que la replicación llegue hasta la hora indicada en la respuesta del primary (`waitUntilOpTimeForRead`). Cuando esa escritura llega por replicación, lee el `config.cache.*` local y rellena la lista de propiedad en memoria.

Para que una lectura del secondary actualice la lista de propiedad, antes tienen que terminar una escritura del primary y su replicación. Es porque el paso 2 es una **escritura**.

El motivo por el que el secondary no pregunta directamente al config server no está en los comentarios del código fuente. Este artículo interpreta esta estructura como un diseño para alinear en el tiempo los datos replicados y la lista de propiedad. Si el secondary se enterara antes, solo por la lista de propiedad, de una migración de chunk que todavía no ha recibido por replicación, los documentos y la lista de propiedad no coincidirían. Si recibe ambos por el mismo flujo de replicación, ese desajuste no ocurre. Esta interpretación es una inferencia deducida del código fuente.

## Qué secondary se bloquean cuando el primary se detiene

La lista de propiedad está en memoria. Cuando se reinicia `mongod`, la lista de propiedad en memoria empieza vacía (`metadata_manager.cpp:246-252`). El `config.cache.*` del disco sigue ahí, pero la lista de propiedad en memoria se rellena en la primera actualización. Por eso, un nodo reiniciado rechaza con `StaleConfig` la primera lectura de cada colección y actualiza la lista de propiedad.

Ahora superpongamos la situación en que el primary no puede escribir. El primary con el proceso vivo pero las escrituras detenidas se trató en el [artículo 5](/es/dev/MongoDB/primary-alive-but-stuck) de esta serie. Si se comparan los secondary de ese shard en tres casos, queda así.

| secondary | Lista de propiedad en memoria | Resultado de la lectura |
|---|---|---|
| Sin reiniciar, colección que ya estaba leyendo | Existe | Sigue leyendo |
| Sin reiniciar, colección que lee por primera vez | No existe | Rechaza por fallo de actualización |
| Reiniciado | No existe para ninguna colección | Rechaza la primera lectura de cada colección por fallo de actualización |

El secondary reiniciado envía un comando al primary para actualizar. Pero el primary no puede escribir en `config.cache.*`. El secondary choca con el límite de 30 segundos o falla la actualización mientras espera la replicación. Como la lista de propiedad sigue en UNKNOWN, la siguiente lectura sigue el mismo camino. Hasta que haya un primary sano, este nodo no puede procesar ni una sola lectura de ese shard.

Una readPreference como `secondaryPreferred` es una regla para elegir a qué nodo enviar la lectura. No decide de dónde recibe ese nodo la lista de propiedad. Aunque las lecturas se desvíen a los secondary, la actualización de la lista de propiedad sigue atada a las escrituras del primary.

## Cómo se ve desde la aplicación

`StaleConfig` es un error que se intercambian `mongod` y mongos. Cuando mongos recibe este error, espera la actualización y reintenta. Por eso puede que la aplicación no vea `StaleConfig` tal cual. Mientras mongos reintenta, la petición de la aplicación espera la respuesta. Desde la aplicación puede verse solo como un timeout de conexión o un timeout de socket.

Las señales que hay que buscar en esta situación son las siguientes.

- En el log del secondary reiniciado quedan fallos de `forceRoutingTableRefresh` o de `_flushRoutingTableCacheUpdates`.
- En el log de mongos se repite `StaleConfig` (13388).
- Siguiendo el código fuente, el mensaje de error que da un nodo con la lista de propiedad vacía es `this shard no longer contains chunks for <ns>` (`collection_sharding_state.cpp`, inferencia basada en el código fuente).
- Las lecturas enviadas a un secondary del mismo shard que no se reinició tienen éxito.

## Alternativa: readConcern "available"

Si se lee con `readConcern: "available"`, el nodo se salta la comprobación de shard version. El invariant de `collection_sharding_state.cpp:210-212` comprueba esta premisa. Aunque no haya lista de propiedad, el nodo responde a la lectura.

El precio son los documentos huérfanos. Las notas de la versión 3.6 dicen que la lista de propiedad del secondary es el mecanismo que evita los documentos huérfanos y que con `"available"` no existe esa protección. En el momento intermedio de la tabla anterior, el documento X podría aparecer dos veces.

```javascript
// mongos에 연결한 셸 예시
db.store_inventory.find({ "_id.productId": 1001 })
  .readPref("secondaryPreferred")
  .readConcern("available")
```

Usarlo o no se decide según la exactitud que necesite el resultado de la consulta. Se puede elegir para pantallas en las que se toleran duplicados o documentos ya migrados (por ejemplo, una indicación aproximada de existencias). No se usa en consultas en las que el número de registros tiene que cuadrar, como pagos·liquidaciones.

## Pautas prácticas

- No reiniciar secondary en un shard cuyo primary está detenido. En el momento del reinicio, un nodo que está leyendo pasa a ser un nodo que no puede leer.
- Las lecturas del secondary solo se desbloquean cuando hay un primary sano. Cuando el primary vuelve a escribir, la actualización del secondary termina enseguida. El orden de respuesta para tener un primary sano está en el [artículo 4](/es/dev/MongoDB/cooperative-interrupt-killop-stepdown).
- Poner un timeout corto en el lado de las consultas. Así no se acumulan peticiones mientras mongos reintenta.
- Tener una ruta alternativa para cuando fallen las consultas. Mostrar valores cacheados o responder con funcionalidad reducida.
- Usar `readConcern: "available"` solo en consultas que puedan aceptar documentos huérfanos.

> [!WARNING]
> **Trampa**: reiniciar un secondary es una medida habitual de "a ver si así revive". En esta situación, convierte un secondary que estaba leyendo en uno que no puede leer. Al reiniciar, la lista de propiedad en memoria se vacía. Para rellenar esa lista de propiedad hace falta una escritura del primary detenido.

## Reproducirlo uno mismo

Es un procedimiento que no se ha verificado ejecutándolo. El procedimiento y los resultados de abajo son lo esperado con base en el código fuente.

Lo que hace falta son los binarios de MongoDB 4.2. El operador levanta en local 1 replica set de config server, 2 shards (cada uno un replica set de 3 nodos) y 1 mongos.

1. Fragmentar la colección `store_inventory` con la shard key hashed `_id` e insertar documentos.
   ```javascript
   sh.enableSharding("demo")
   sh.shardCollection("demo.store_inventory", { _id: "hashed" })
   for (let p = 1; p <= 100; p++)
     for (let s = 1; s <= 20; s++)
       db.getSiblingDB("demo").store_inventory.insertOne({ _id: { productId: p, storeId: s }, qty: 10 })
   ```
2. Poner tags a los dos secondary de shardA (`{ node: "a1" }`, `{ node: "a2" }`). En el mismo reconfig, cambiar a 0 el `priority` de ambos secondary. Es una configuración para que no haya elección cuando se detenga el primary.
3. Elegir un documento que esté en shardA. Se confirma con el nombre de shard de `find(...).explain()`.
4. A través de mongos, leer ese documento una vez desde cada secondary. Los dos nodos quedan con la lista de propiedad en memoria rellenada.
   ```javascript
   db.store_inventory.find({ _id: { productId: 1, storeId: 1 } })
     .readPref("secondary", [{ node: "a1" }]).maxTimeMS(60000)
   ```
5. Enviar `kill -STOP <pid>` al PID del primary de shardA.
6. Reiniciar solo el nodo a1. Levantarlo de nuevo con las mismas opciones.
7. Volver a enviar la consulta del paso 4 a a1 y a a2 por separado. Siempre a través de mongos. Si se conecta directamente al secondary para leer, no se adjunta la shard version y la comprobación ni siquiera ocurre.
8. Despertar el primary con `kill -CONT <pid>` y volver a enviar la consulta a a1.

El resultado esperado es el siguiente.

| Paso | a1 (reiniciado) | a2 (sin reiniciar) |
|---|---|---|
| Paso 7 | Tarda en responder y falla. Queda un fallo de actualización en el log de a1 y `StaleConfig` en el log de mongos | Responde enseguida |
| Paso 8 | Responde | Responde |

> [!WARNING]
> **Límites de esta reproducción**: `SIGSTOP` detiene todo el proceso. Como también se detiene la respuesta al heartbeat, el replica set considera el primary "sin contacto". En cambio, un primary cuyo motor cayó en un livelock responde al heartbeat y solo deja de poder escribir ([artículo 5](/es/dev/MongoDB/primary-alive-but-stuck)). Con priority 0 se evitó la elección, pero desde el paso en que a1 busca el primary ya difiere de la situación real. Por eso, el error del paso 7 puede salir no por el límite de 30 segundos sino de la familia "no se encuentra el primary". Sirve para ver la diferencia de que solo se bloquea el nodo reiniciado.

## Lo que no se pudo confirmar

> [!WARNING]
> - No se pudo confirmar si el error que mongos devuelve a la aplicación en esta situación es `StaleConfig` o de la familia de los timeouts. "Desde la aplicación puede verse como un timeout" es una afirmación general.
> - El motivo por el que el secondary no pregunta directamente al config server no está escrito en el código fuente. La explicación anterior es una inferencia.
> - No se verificó por separado si una colección no fragmentada sigue el mismo camino justo después de un reinicio.
> - No se verificó si en versiones posteriores a 4.2 cambió la ruta de actualización del secondary.
> - «Reproducirlo uno mismo» no se ejecutó.

## Referencias

- [error_codes.err:319 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/base/error_codes.err#L319): github.com
- [collection_sharding_state.cpp:201-278 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/collection_sharding_state.cpp#L201-L278): github.com
- [collection_sharding_runtime.h:85-86 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/collection_sharding_runtime.h#L85-L86): github.com
- [metadata_manager.cpp:246-252 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/metadata_manager.cpp#L246-L252): github.com
- [shard_filtering_metadata_refresh.cpp:57-100 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/shard_filtering_metadata_refresh.cpp#L57-L100): github.com
- [shard_server_catalog_cache_loader.cpp:268-290 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/shard_server_catalog_cache_loader.cpp#L268-L290): github.com
- [flush_routing_table_cache_updates_command.cpp:60-63 (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/db/s/flush_routing_table_cache_updates_command.cpp#L60-L63): github.com
- [Notas de la versión MongoDB 3.6, Sharded Clusters (rama v4.2 de docs)](https://github.com/mongodb/docs/blob/v4.2/source/release-notes/3.6.txt): github.com

## Documentos relacionados

- [Número de viajes de ida y vuelta que generan un bulk ORDERED y una shard key hashed (1/6)](/es/dev/MongoDB/ordered-bulk-hashed-shard-round-trips): dev/MongoDB/ordered-bulk-hashed-shard-round-trips
- [Reintentos de la aplicación y retryWrites, socketTimeout y maxTimeMS (2/6)](/es/dev/MongoDB/retry-writes-and-app-retry): dev/MongoDB/retry-writes-and-app-retry
- [Livelock en el bucle de pausa de snapshot de WiredTiger (3/6)](/es/dev/MongoDB/wiredtiger-snapshot-spin-livelock): dev/MongoDB/wiredtiger-snapshot-spin-livelock
- [killOp·maxTimeMS·stepDown·SIGTERM son cooperativos (4/6)](/es/dev/MongoDB/cooperative-interrupt-killop-stepdown): dev/MongoDB/cooperative-interrupt-killop-stepdown
- [Un primary con heartbeat vivo que no logra trabajar (5/6)](/es/dev/MongoDB/primary-alive-but-stuck): dev/MongoDB/primary-alive-but-stuck
