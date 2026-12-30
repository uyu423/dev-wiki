---
title: "Patrón de aislamiento con subagentes en MCP (extender la idea de Context7 a Atlassian/GitHub)"
description: "Patrón para aislar salidas ruidosas de herramientas MCP de lectura usando subagentes (33-94% ahorro) + ejemplo mínimo"
createdAt: 2026-03-16T16:20:00.690Z
updatedAt: 2026-03-16T16:45:21.930Z
tags: ["progressive-disclosure","read-write-separation","github","mcp","subagent","context-window","context7","atlassian"]
---

> [!NOTE]
> Este documento resume un patrón para evitar que las respuestas de herramientas MCP "inunden" la ventana de contexto principal, usando **aislamiento por subagentes + modos resumen/detalle + separación lectura/escritura**.

## Contexto: por qué hace falta este patrón

Cuando el agente principal llama herramientas MCP directamente, **la respuesta completa se inyecta en el contexto principal**. Esto suele causar dos problemas:

1) **Desperdicio de contexto (ruido)**
- Las APIs devuelven muchos campos irrelevantes (metadatos, listas de URLs, fixtures de tests, etc.) y ese ruido se acumula.

2) **Peor calidad de información (límite de respuesta única)**
- Las preguntas reales son compuestas (p. ej. "¿qué cambios riesgosos hay en el PR #123?"). Las herramientas MCP crudas suelen devolver solo **un endpoint**.
- Terminas encadenando diff/archivos/comentarios/estado y consumes aún más contexto.

## Idea central: aislamiento por subagentes + destilación

En vez de usar el contexto principal como "almacén", delega lecturas a un subagente en un contexto aislado y devuelve solo lo esencial.

```text
[Main]  "Revisa el PR #123"
  -> spawn
[Subagente (contexto aislado)]
  -> Metadatos del PR
  -> Diff
  -> Lista de archivos
  -> Reviews/comentarios/estado
  -> Quitar ruido + análisis de patrones + estructurar
  <- Devolver solo resumen (o texto completo)
```

Esto es aplicar el principio de "progressive disclosure" de [gestión de contexto/tokens (coreano)](/ko/dev/ai-agent/context-token-management) a la capa de herramientas.

### Separación lectura/escritura (importante)

- **Lectura**: subagente (buscar/obtener/resumir/normalizar)
- **Escritura**: agente principal (comentar, cambiar estados, merge, etc.)

> [!WARNING]
> Dar capacidades de escritura a un subagente de lectura aumenta el impacto de prompt injection o acciones no deseadas.

## La vibra de Context7

Las búsquedas tipo Context7 separan **"Resolve"** y **"Fetch"**:

- Paso 1: `resolveLibraryId` convierte un nombre difuso en un ID preciso
- Paso 2: `queryDocs` obtiene solo lo necesario con "ID + pregunta"

Esto se generaliza a otras integraciones MCP.

- **Progressive disclosure**: empezar liviano y ampliar solo cuando haga falta
- **Payload accionable**: devolver algo útil para el siguiente paso (resumen/tabla/checklist) en vez de JSON crudo

## Aplicación a fuentes tipo Atlassian/GitHub

### Ejemplo 1) Revisar un PR es multi-llamada
- Metadatos no alcanzan.
- Necesitas diff, archivos cambiados, comentarios de review, estado de CI, etc.

El subagente agrupa esto como "consulta compuesta" y devuelve **resumen + riesgos + próximos pasos**.

### Ejemplo 2) Issues/docs encajan en "buscar -> leer"
- Buscar retorna listas/snippets.
- La respuesta real requiere leer ítems/secciones específicas.

Entonces "Resolve (buscar) -> Fetch (leer detalle)" suele mejorar tokens y calidad.

## Por qué Atlassian/GitHub (como vendors) quizá no publiquen un plugin oficial con este patrón

Aquí, "upstream" no significa repos de servidores MCP. Significa que un vendor (p. ej. Atlassian/GitHub) distribuya un **plugin oficial** que implemente aislamiento por subagentes.

Es técnicamente posible, pero la distribución oficial suele tener incentivos débiles y una carga de mantenimiento y responsabilidad mucho mayor:

- **Dependencia del host**: el patrón está muy atado al UX de subagent/skill/command de un host específico. Soportar múltiples hosts/runtimes implica múltiples implementaciones y matrices de soporte.
- **Costo de soporte y mantenimiento**: hay que seguir tanto cambios del API del vendor como cambios del host/plugin API, además de heurísticas para modos resumen/detalle.
- **Seguridad y responsabilidad**: incluso en modo read-only, el texto no estructurado (issues, docs, comentarios) puede ser largo y sensible. La destilación puede filtrar datos o malinterpretar, y las cadenas de prompt injection pasan a ser responsabilidad del vendor.
- **Auth y compliance**: scopes, almacenamiento/revocación/auditoría varían por cliente, y sumar un canal de distribución aumenta la complejidad operativa.
- **Estrategia de producto**: a veces es más atractivo absorber estas optimizaciones en la UI o en asistentes de primera parte, en lugar de publicar un plugin público.

Además, MCP se centra en el intercambio de contexto y deja la **gestión del presupuesto de contexto (resumen/caché/consultas compuestas)** a hosts y middleware; por eso este patrón suele aparecer como middleware de usuarios/comunidad más que como plugin oficial del vendor.

## Opinión de alcance: middleware para MCPs de “obtención de información no estructurada”

Esta idea encaja especialmente en integraciones cuyo objetivo principal es **obtener información no estructurada (read)**, más que en MCPs de manipulación directa (write).

- Lo no estructurado es largo y ruidoso; contamina rápido el contexto principal.
- La mayoría de preguntas son "encuentra lo clave y contesta".

Plantilla común:

- **Resolve (búsqueda/puntero)** → **Fetch (contenido bruto)** → **Extract (relevante)** → **Normalize (estructura)** → **Return (summary/detail)**

Ejemplos genéricos:
- docs / wikis / guías / runbooks
- issues / tickets / comentarios / hilos
- logs / eventos / alertas / diagnósticos
- artefactos de texto en archivos u object storage

La clave no es hacer el server más listo; es que el middleware **gestione el presupuesto de contexto**.

## Ahorro de contexto medido (ejemplo)

Comparación aproximada basada en **caracteres inyectados al contexto principal**.

| Tipo | MCP directo | Subagente | Ahorro |
|---|---:|---:|---:|
| Docs (routing) | 12,800 chars | 3,800 chars | 70% |
| Docs (hooks) | 15,000 chars | 3,200 chars | 79% |
| Issue único | 1,200 chars | 600 chars | 50% |
| Búsqueda (10) | 12,000 chars | 1,100 chars | 91% |
| Búsqueda docs (5) | 3,000 chars | 2,000 chars | 33% |
| Resumen PR | 14,500 chars | 2,500 chars | 83% |
| Diff PR grande | 30,000 chars | 3,500 chars | 88% |
| Consulta PR compuesta | 59,500 chars | 3,500 chars | 94% |

### Trade-off summary vs detail

- **summary**: mejor para estado/overview
- **detail**: mejor para implementación/review con texto completo

## Pros y contras

### Pros
- preserva el contexto principal (sesiones más largas)
- elimina ruido y mejora decisiones
- mejora completitud con consultas compuestas

### Contras
- overhead de spawn/lookup
- pérdida de detalle en summary
- mayor complejidad operativa

## Guardrails prácticos

- subagentes read-only; write solo en main
- cambio de modo explícito
- límites de llamadas
- allowlist por prefijo de tools
- ante errores de auth/conexión: guiar, no entrar en loops

## Ejemplo mínimo (prompts/skills/agentes/comandos)

> [!NOTE]
> Estructura minimal, neutral al proveedor.

```text
mcp-subagent-plugins/
  .claude-plugin/marketplace.json
  plugins/acme-github/{plugin.json,commands,skills,agents}
  plugins/acme-atlassian/{...}
  plugins/acme-context7/{...}
```

## Referencias

- [MCP Architecture overview](https://modelcontextprotocol.io/docs/concepts/architecture): modelcontextprotocol.io
- [Context7 resolveLibraryId](https://context7.com/docs/agentic-tools/ai-sdk/tools/resolve-library-id): context7.com
- [Context7 queryDocs](https://context7.com/docs/agentic-tools/ai-sdk/tools/query-docs): context7.com
- [Gestión de contexto/tokens (coreano)](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
