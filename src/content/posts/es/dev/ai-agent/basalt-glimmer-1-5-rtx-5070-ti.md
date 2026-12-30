---
title: "Ejecutar Glimmer 1.5 30B en una RTX 5070 Ti de 16GB"
description: "Por qué elegí Basalt y STQ 3.00, la VRAM medida con un contexto de 256K y un parche DFlash2 que aceleró un 23% la generación en coreano."
createdAt: 2026-12-30T15:44:26.019Z
updatedAt: 2026-12-30T15:44:27.360Z
tags: ["basalt","korean","rtx-5070-ti","speculative-decoding","dflash2","stq","quantization","local-llm","muse-glimmer","docker"]
---

> [!NOTE]
> Esta es la experiencia de elegir motor de inferencia, cuantización y modelo borrador (drafter) para ejecutar Muse Glimmer 1.5 30B en una sola RTX 5070 Ti (16GB de VRAM). Sirve a quien quiera usar un modelo denso de 30B en una tarjeta de 16GB o tenga un LLM local que genera coreano con lentitud. La configuración final es Basalt v0.12.0, STQ 3.00, 256K de contexto y un parche DFlash2 para coreano. Todas las cifras y versiones son del 2026-12-31.

## Resumen de resultados

- Con un parche para coreano en el modelo borrador, la generación media en coreano pasó de 86 t/s a 106 t/s, un 23% más
- Con temperatura 0, las 14 respuestas fueron idénticas, carácter por carácter, antes y después del parche
- Con una entrada de 242,777 tokens, todo el estado de la conversación (caché KV) permaneció en la VRAM
- En esa misma prueba quedaron libres al menos 888MiB de VRAM

La configuración anterior, Ollama con IQ3_XXS, daba 50.6 t/s con una entrada de unos 14,000 tokens. Esa cifra se obtuvo con otra pregunta y sin separar por idioma, así que no permite calcular cuántas veces más rápido es Basalt.

## Entorno de prueba

| Elemento | Valor |
|---|---|
| GPU | RTX 5070 Ti 16GB, sin monitor conectado |
| Límites de la GPU | Máximo de 2,100MHz y 250W |
| PCIe | 4.0 x4 |
| CPU / RAM | Ryzen 5 8500G / 30GB |
| SO / controlador | Ubuntu 24.04 / 580.196.07 |
| Uso | Agente de IA personal con herramientas, resúmenes y clasificación en coreano |

La frecuencia de la GPU está limitada para reducir el calor. En Ollama, ese límite bajó la generación de 58.4 t/s a 50.6 t/s, un 13%. Una 5070 Ti sin límite puede superar las cifras de Basalt que aparecen más abajo.

## Términos

| Término | Significado |
|---|---|
| Modelo denso | Lee todos sus pesos para generar cada token. Se ralentiza mucho si los pesos no caben en la VRAM |
| STQ | Formato de cuantización de pocos bits que usan los archivos `.basalt`, propios de Basalt |
| bpw | Número medio de bits por peso |
| KLD | Distancia entre las probabilidades de salida y las del modelo original. Cuanto menor, más cerca |
| DFlash2 | Modelo borrador que predice varios tokens siguientes. El modelo principal los verifica y conserva solo los correctos |

## Por qué Basalt

[Basalt](https://github.com/jesdga95/basalt) es un servidor de inferencia para GPU de NVIDIA con API compatibles con OpenAI y Anthropic. Hubo 2 motivos para dejar Ollama.

1. Puede usar el modelo borrador DFlash2 de Glimmer 1.5, que ya viene dentro de los archivos STQ.
2. Hay un archivo STQ pensado para 16GB. El modelo principal, el borrador, la entrada de imágenes y 128K de contexto caben en una sola tarjeta.

Los archivos GGUF no se pueden reutilizar. Basalt solo lee archivos `.basalt` y, a fecha de 2026-12-30, no podía convertir desde GGUF modelos densos como Glimmer. Aunque ya tengas un archivo IQ3, hay que descargar uno STQ.

## Cuantización elegida: STQ 3.00

Solo los pesos originales ocupan unos 55GB, así que una tarjeta de 16GB necesita un modelo cuantizado. Los candidatos eran IQ4_XS, STQ 3.50 y STQ 3.00.

### Por qué no IQ4_XS

Lo estudié cuando aún usaba Ollama. Incluso el IQ4_XS más pequeño coloca 13.5GB de pesos en la GPU. Al sumar el módulo de imágenes (unos 2.2GB) y la caché KV, un contexto de 64K ya necesita 16.9GB. Con el módulo de imágenes en la CPU sí cabe, pero una sola captura de pantalla seguía sin terminar después de más de 40 segundos. La GPU tardó 1.2 segundos.

### Comparación entre STQ 3.50 y 3.00

Las cifras de KLD y de coincidencia top-1 proceden del [documento de precisión de Basalt](https://github.com/jesdga95/basalt/blob/main/docs/precision/museglimmer.md). No las medí yo.

| Elemento | STQ 3.50 | STQ 3.00 | NVFP4 oficial |
|---|---:|---:|---:|
| bpw medio | 3.59 | 3.09 | aprox. 4.5 |
| Pesos de texto | 11.93GiB | 10.47GiB | 14.59GiB |
| KLD total | 0.035 | 0.064 | 0.049 |
| Coincidencia top-1 con el original | 94.3% | 92.4% | 93.1% |
| KLD en llamadas a herramientas | 0.008 | 0.014 | 0.011 |

STQ 3.50 tiene mejores cifras de calidad. Aun así elegí 3.00 por la VRAM. Para un agente que combina conversaciones largas con imágenes, consideré más útil tener VRAM libre que una pequeña diferencia de KLD.

Con STQ 3.50 y los 128K de contexto completamente llenos quedarían solo unos 0.15GiB. Es un cálculo hecho a partir de las mediciones de 3.00. No he ejecutado 3.50.

> [!WARNING]
> La coincidencia top-1 no es la tasa de aciertos. Indica con qué frecuencia el modelo coloca en primer lugar el mismo token que el original. Una diferencia de 1.8 puntos porcentuales no significa 1.8 puntos más de respuestas incorrectas.

## Instalación

### Compilar la imagen

Se compila solo con el código de Glimmer.

```bash
git clone --depth 1 --branch v0.12.0 https://github.com/jesdga95/basalt src
docker buildx build --build-arg BASALT_MODELS=museglimmer \
  -t basalt:0.12.0-glimmer --load src
```

Descarga `Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt` (14.9GB) del [repositorio STQ](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt) en `models/`.

### Configuración de Basalt

Guarda esto como `data/basalt_config.json`. El contenedor se ejecuta con el uid 1000, por lo que ese usuario necesita permiso de escritura en `data/`.

```json
{
  "version": 2,
  "models": [
    {
      "model": "/models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt",
      "alias": "glimmer15-stq3",
      "gpu": "0",
      "max-context": 131072,
      "kv": "int8",
      "kv-resident": "auto",
      "spec": 16,
      "vision": "dynamic",
      "vram-reserve-mib": 300,
      "reasoning-effort": "medium"
    }
  ],
  "server": { "host": "0.0.0.0", "port": 8080 }
}
```

| Ajuste | Función |
|---|---|
| `kv: int8` | Guarda la caché KV en 8 bits. Según el documento oficial, la KLD aumenta 0.0002 |
| `kv-resident: auto` | Deja en la RAM solo la parte de KV que no cabe en la VRAM |
| `spec: 16` | Activa DFlash2, con hasta 15 tokens predichos cada vez |
| `vision: dynamic` | Mantiene el módulo de imágenes en la RAM y lo usa en la GPU cuando hace falta |

### Docker Compose

```yaml
services:
  basalt:
    image: basalt:0.12.0-glimmer
    pull_policy: never
    command: ["--api-key-file", "/run/secrets/api_key"]
    runtime: nvidia
    restart: unless-stopped
    ulimits:
      memlock: -1
    environment:
      - NVIDIA_VISIBLE_DEVICES=0
      - NVIDIA_DRIVER_CAPABILITIES=compute,utility,video
      - LD_LIBRARY_PATH=/lib/x86_64-linux-gnu:/usr/local/cuda/lib64
    volumes:
      - ./models:/models:ro
      - ./secrets:/run/secrets:ro
      - ./data:/data
    ports:
      - 127.0.0.1:8080:8080
```

Guarda en `secrets/api_key` una clave aleatoria creada por ti. `memlock` no tiene límite porque el valor por defecto del contenedor es 8MB y puede impedir que Basalt reserve RAM fijada (pinned).

> [!WARNING]
> Revisa `LD_LIBRARY_PATH` si usas el controlador 580. La imagen v0.12.0 incluye una `libcuda` de compatibilidad para el controlador 615 y por defecto la carga primero. NVIDIA no admite esa combinación en GeForce. El valor anterior hace que se busque primero la `libcuda` del controlador del host.

## Ampliar el contexto de 128K a 256K

La caché KV de Glimmer 1.5 es pequeña, así que ampliar el contexto añadió poca VRAM. Tras poner `max-context` en `262144` y reiniciar, el embedding de tokens (unos 0.7GiB) pasó a la RAM. Toda la caché KV permaneció en la VRAM.

| Longitud de entrada | Tiempo de la primera lectura |
|---:|---:|
| 14,177 tokens | 4.7 s |
| 68,477 tokens | 27.7 s |
| 242,777 tokens | 159 s |

En las 3 entradas, el modelo encontró una frase escondida en el texto. La velocidad de generación con preguntas cortas fue la misma con 128K y con 256K. Con 256K, el uso máximo de VRAM fue de 14,952MiB.

Según los cálculos, a partir de 384K una parte de la caché KV pasa a la RAM. Este equipo tiene un enlace PCIe x4, así que me quedé en 256K.

> [!WARNING]
> Para medir la VRAM libre hay que llenar el contexto por completo. La caché KV crece con la conversación. Con el ajuste de 128K llené solo 68K y concluí que quedaban 1.3GiB. El valor calculado con el contexto lleno era de unos 0.9GiB.

## Parche DFlash2 para coreano

### Por qué el coreano es más lento

DFlash2 acelera solo en la medida en que acierta. El modelo borrador original predice peor el coreano que el inglés o el código. Antes del parche, este servidor daba una media de 86 t/s en coreano, 121 t/s en inglés y 184 t/s en código.

El [parche KO-DFlash2](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch) contiene pesos del modelo borrador reentrenados sobre todo con coreano. No cambia el modelo principal. Su autor indica una mejora del 20–24% en prosa coreana, medida en un DGX Spark con una compilación local de v0.11.0.

### Aplicar el parche

1. Descarga `muse-glimmer-1.5-ko-dflash2-v1.df2patch` (1.5GB) y `apply_basalt_ko_dflash2.py` del repositorio del parche en la misma carpeta.
2. Compara el `sha256sum` de cada archivo con `SHA256SUMS.txt`.
3. Lee el script. La versión que revisé usa solo la biblioteca estándar y no se conecta a la red.
4. Comprueba que haya al menos 15GB libres en el disco y ejecuta el comando siguiente. Aquí tardó 66 segundos. Si aparece `integrity check PASSED`, ha funcionado.
5. Cambia `model` en la configuración por la ruta del archivo nuevo y reinicia Basalt. Si mantienes el mismo `alias`, no hay que cambiar nada en los clientes.

```bash
python3 apply_basalt_ko_dflash2.py \
  --target models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50.basalt \
  --out models/Muse-Glimmer-1.5-30B-STQ-3.00bpw-Attn3.50-KO-DFlash2.basalt
```

El archivo original no se modifica. Para deshacer el cambio, vuelve a poner su ruta en `model` y reinicia.

### Mediciones

Ejecuté 14 preguntas 2 veces antes y 2 veces después del parche, con temperatura 0 y un máximo de 600 tokens. La velocidad se mide desde el primer token generado.

| Tipo | Antes | Después | Cambio |
|---|---:|---:|---:|
| Coreano, 8 preguntas | 86 t/s | 106 t/s | +23% |
| Inglés, 3 preguntas | 121 t/s | 121 t/s | igual |
| Código, 3 preguntas | 184 t/s | 178 t/s | -3% |

- La mejora en cada pregunta en coreano varió entre el 6% y el 44%
- El -3% en código es menor que la diferencia del 3.5% entre las 2 mediciones previas al parche
- Las llamadas a herramientas, las imágenes y una entrada de 68K funcionaron bien después del parche

Las clasificaciones que responden con 1 o 2 tokens apenas mejoran, porque no quedan más tokens que predecir. El parche conviene para generar textos largos en coreano, como resúmenes, traducciones y redacción.

[Los comentarios de la publicación original](https://arca.live/b/alpaca/193477305) (en coreano) recogen resultados con otro hardware: un 21% más en prosa coreana con una RTX 5090 Laptop, un 30% en el conjunto de 2 preguntas con una RTX 3090 Ti y entre un 10% y un 15% con una RTX 5080.

## Comportamiento de la API que conviene conocer

Lo comprobé en v0.12.0.

- `/v1/completions` ignora `logprobs` sin dar error. Usa `/v1/chat/completions` si necesitas probabilidades.
- El razonamiento de Glimmer no se puede desactivar del todo. `reasoning_effort: "none"` se trata como `low`.
- Si solo necesitas la probabilidad de una respuesta corta, usa `reasoning_budget_tokens: 1`. Tardó 0.5 segundos por pregunta, frente a 3.1 segundos con `low`.
- Un nombre de modelo incorrecto también devuelve 200, así que el nombre no sirve para detectar errores de configuración.
- Por defecto se procesa una sola petición a la vez. Las demás esperan mientras se lee una entrada larga.
- Un reinicio corta la petición en curso. Reiniciar tardó unos 9 segundos.

## Qué archivo elegir según la VRAM

Solo probé STQ 3.00 con 16GB. La tabla recoge las recomendaciones del [documento del modelo de Basalt](https://github.com/jesdga95/basalt/blob/main/docs/models/museglimmer.md).

| Archivo | GPU recomendada |
|---|---|
| STQ 3.50 | 24GB, o 2 de 16GB |
| STQ 3.00 | 16GB (con borrador, imágenes y 128K) |
| STQ 2.50 | 12GB (texto, 128K), o 16GB (256K o más) |
| STQ 2.00 | 12GB (con borrador, imágenes y 128K) |

En una tarjeta de 16GB recomiendo empezar con STQ 3.00 y 128K. Llena el contexto para comprobar cuánta VRAM queda antes de pasar a 256K. Aplica el parche KO-DFlash2 si generas textos largos en coreano.

## Lo que no se probó

- La diferencia de calidad en coreano entre STQ 3.00 y el IQ3_XXS anterior
- La velocidad y el uso de VRAM de STQ 3.50
- El rendimiento con 2 o más peticiones simultáneas
- La estabilidad con 256K llenos en una GPU que además tenga un monitor conectado

## Referencias

- [Repositorio de Basalt](https://github.com/jesdga95/basalt): github.com
- [Archivos STQ de Glimmer 1.5](https://huggingface.co/florian862-art/Muse-Glimmer-1.5-30B-STQ-Basalt): huggingface.co
- [Parche KO-DFlash2](https://huggingface.co/bjh1004/Muse-Glimmer-1.5-KO-DFlash2-Basalt-Patch): huggingface.co
- [Presentación de KO-DFlash2 y opiniones de usuarios (en coreano)](https://arca.live/b/alpaca/193477305): arca.live

## Páginas relacionadas

- [Más allá del RAG simple: búsqueda híbrida, reranking, GraphRAG y contexto largo (en coreano)](/ko/dev/ai-agent/rag-pragmatic-playbook): dev/ai-agent/rag-pragmatic-playbook
