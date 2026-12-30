---
title: "Un bulk ORDERED de 1,000 escrituras sobre una colección MongoDB con shard key hashed genera unos 800 viajes de ida y vuelta en serie"
description: "Con shard key hashed, mongos corta un bulk ORDERED y espera la respuesta cada vez que cambia el shard de destino. Con 5 shards, 1,000 escrituras son unos 800 viajes de ida y vuelta en serie."
createdAt: 2026-11-05T02:20:00.000Z
updatedAt: 2026-11-05T02:20:00.000Z
tags: [mongodb, sharding, bulk-write, hashed-shard-key, mongos, spring-data-mongodb]
series: { id: mongodb-ops, order: 1 }
---

> [!NOTE]
> **Versión**: MongoDB 4.2 (código fuente con la etiqueta `r4.2.12` y manual de 4.2). El soporte de 4.2 terminó el 2023-04-30. No he comprobado cómo se comporta mongos a partir de 4.4.[^unverified-v44]

## Resumen

Al recibir un bulk ORDERED, mongos envía solo el tramo consecutivo que va al mismo shard y espera la respuesta antes de crear el siguiente lote. Una shard key hashed dispersa los documentos vecinos entre varios shards, así que el lote se corta casi en cada documento.

Con $n$ documentos y $S$ shards, el número esperado de viajes de ida y vuelta es:

$$
1 + (n - 1)\left(1 - \frac{1}{S}\right)
$$

Enviar 1,000 documentos a 5 shards supone **unos 800 viajes**. Si el bulk no depende del orden, cámbialo a `BulkMode.UNORDERED` y mongos enviará a la vez un lote por shard.

## Conceptos previos

### Escrituras bulk

Una escritura bulk reúne varios insert, update, replace y delete en una sola petición. En la shell se usa `db.collection.bulkWrite()` y en Spring Data MongoDB, `BulkOperations`. Hay dos modos.[^bulk]

| Modo | Cómo se ejecuta | Si falla una escritura |
|---|---|---|
| ordered (predeterminado) | Una escritura tras otra, en orden | Devuelve sin procesar el resto |
| unordered | Puede ejecutarse en paralelo (sin garantía) | Sigue procesando el resto |

### mongos divide el bulk en lotes hijos por shard

En un clúster con sharding, el cliente se conecta a mongos, el enrutador. mongos mira la shard key de cada escritura y decide a qué shard va. Después agrupa las escrituras del mismo shard en un lote hijo (child batch) y lo envía.

El cliente ve una sola petición. Entre mongos y los shards hay un viaje de ida y vuelta por cada lote hijo. En este artículo, un viaje es ese trayecto mongos ↔ shard.

### Una shard key hashed dispersa los documentos vecinos

Una shard key hashed reparte los chunks según el hash del valor de un campo. El manual de 4.2 lo explica así.[^hashed]

> Post-hash, documents with "close" shard key values are unlikely to be on the same chunk or shard

Los documentos de la tienda 1 y la tienda 2 de un mismo producto tienen claves parecidas, pero tras el hash es probable que estén en shards distintos. Es el precio de repartir los datos de manera uniforme.

## ORDERED y UNORDERED crean los lotes de forma distinta

### La regla en el código fuente de mongos

mongos crea los lotes hijos en `BatchWriteOp::targetBatch`.[^source] Un comentario describe así la regla de ordered.

```cpp title="src/mongo/s/write_ops/batch_write_op.cpp"
// Targeting of ordered batches is a bit more complex - to respect the ordering of the
// batch, we can only send:
// A) a single targeted batch to one shard endpoint
// B) multiple targeted batches, but only containing targeted writes for a single write op
```

El caso A cubre la escritura habitual, que va a un solo shard. Por eso, en modo ordered, **cada tramo consecutivo hacia un mismo shard cuesta un viaje**. El modo unordered reparte todas las escrituras restantes y forma un lote por shard. Corta un lote en tres casos.

- El lote hijo llega a `kMaxWriteBatchSize` (100,000 escrituras)
- El lote hijo supera los 16MB (`BSONObjMaxUserSize`)
- El mismo shard necesita un lote con otra shard version

### Un ejemplo con 8 documentos

Supongamos tres shards, A, B y C, y 8 documentos asignados en este orden: A, B, B, C, A, C, C, B. La asignación es inventada.

```mermaid
sequenceDiagram
    participant M as mongos
    participant A as shard A
    participant B as shard B
    participant C as shard C
    Note over M,C: ORDERED, 6 rondas
    M->>A: d1
    A-->>M: respuesta
    M->>B: d2, d3
    B-->>M: respuesta
    M->>C: d4
    C-->>M: respuesta
    Note over M,C: 3 rondas más de la misma forma
    Note over M,C: UNORDERED, 1 ronda
    par envío simultáneo
        M->>A: d1, d5
    and
        M->>B: d2, d3, d8
    and
        M->>C: d4, d6, d7
    end
```

### Cómo 1,000 documentos se convierten en unos 800 viajes

Los viajes de ORDERED son el número de cortes más uno. Dos documentos vecinos comparten shard con probabilidad $1/S$ y no lo comparten con probabilidad $1 - 1/S$. Con 1,000 documentos hay 999 límites. Con 5 shards, unos 799 cortan el lote.[^unverified-chunk]

| Shards | Viajes esperados con ORDERED | Rondas con UNORDERED | Peticiones simultáneas |
|---:|---:|---:|---:|
| 2 | 500.5 | 1 | 2 |
| 3 | 667 | 1 | 3 |
| 4 | 750.25 | 1 | 4 |
| 5 | 800.2 | 1 | 5 |
| 6 | 833.5 | 1 | 6 |
| 8 | 875.125 | 1 | 8 |

> [!IMPORTANT]
> Añadir shards para escribir más rápido hace que cada bulk ORDERED se divida en trozos aún más pequeños.

## Un bulk ORDERED depende de todos los shards

Si un shard se vuelve lento, se detiene el bulk entero. Con 5 shards, un bulk pasa por cada shard unas 160 veces (800 ÷ 5). Si uno responde 10 veces más lento, el bulk espera esa respuesta lenta 160 veces seguidas.

Los valores de la tabla son un ejemplo. Aplican la ley de Little a 20 bulks por segundo, 1ms por viaje y 0.2ms por documento.

| Situación | Tiempo por bulk | Bulks simultáneos |
|---|---:|---:|
| ORDERED, normal | 1.0 s | 20 |
| ORDERED, un shard lento | unos 2.8 s | unos 56 |
| UNORDERED, normal | 41ms | unos 0.8 |
| UNORDERED, un shard lento | 410ms | unos 8 |

UNORDERED también espera al shard más lento, pero solo una vez.

## Ejemplo con Spring Data MongoDB

Antes de crear el bulk, conserva solo el último valor de cada `_id` y cambia el modo.[^unverified-code]

```diff title="StoreInventoryWriter.kt"
 fun saveAll(items: List<StoreInventory>) {
-    val ops = mongoTemplate.bulkOps(BulkMode.ORDERED, StoreInventory::class.java)
-    items.forEach { item ->
+    val deduped = items.associateBy { it.id }.values.toList()
+    val ops = mongoTemplate.bulkOps(BulkMode.UNORDERED, StoreInventory::class.java)
+    deduped.forEach { item ->
```

UNORDERED continúa tras un error, así que hay que volver a procesar solo los documentos que fallaron.

```kotlin title="StoreInventoryWriter.kt"
try {
    ops.execute()
} catch (e: BulkOperationException) {
    // index es la posición de la escritura en el bulk
    val failed = e.errors.map { deduped[it.index] }
    retryOrDeadLetter(failed)
}
```

> [!TIP]
> Con el driver oficial de Java basta una opción: `BulkWriteOptions().ordered(false)`

> [!CAUTION]
> Si el mismo documento aparece dos veces en un bulk UNORDERED, no se puede prever qué escritura se aplica al final.

## Lista de comprobación

- [x] Comprueba si el bulk depende del orden
- [x] Si no depende, cambia ~~ORDERED~~ por UNORDERED
- [ ] Añade código para tratar los fallos parciales
  - Reintenta solo el `index` que falló o envíalo a otra cola
- [ ] Busca bulks ORDERED antes de añadir shards

> [!WARNING]
> Tanto `bulkOps` de Spring Data MongoDB como `bulkWrite()` de la shell usan ordered por defecto. Si no has indicado el modo, estás usando ORDERED.

## Reprodúcelo tú mismo

No he ejecutado este procedimiento. El resultado esperado se basa en el código fuente.

<details>
<summary>Mostrar los pasos</summary>

1. Inicia un clúster local con 5 shards.

   ```bash
   mlaunch init --replicaset --nodes 1 --sharded 5
   ```

2. Conéctate a mongos y aplica sharding a la colección con una clave hashed.
3. Anota `db.serverStatus().metrics.commands.update.total` en el primary de cada shard.
4. Envía 1,000 replace con `_id` distintos y `{ ordered: true }`.
5. Vuelve a leer el valor en cada shard y suma los incrementos.

</details>

[^unverified-v44]: No he comprobado si mongos forma los lotes igual a partir de 4.4. La evidencia es el código fuente y el manual de 4.2.
[^bulk]: [Bulk Write Operations (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/bulk-write-operations.txt), sección Ordered vs Unordered Operations.
[^hashed]: [Hashed Sharding (v4.2)](https://github.com/mongodb/docs/blob/v4.2/source/core/hashed-sharding.txt)
[^source]: [batch_write_op.cpp (r4.2.12)](https://github.com/mongodb/mongo/blob/r4.2.12/src/mongo/s/write_ops/batch_write_op.cpp), comentario de las líneas 263-292.
[^unverified-chunk]: Supone que los documentos se reparten de forma uniforme e independiente entre todos los shards. Si los chunks se acumulan en un shard, hay menos viajes. No he calculado cuántos menos.
[^unverified-code]: El ejemplo en Kotlin usa la API `BulkOperations` de Spring Data MongoDB, pero no lo he ejecutado.
