---
title: "requarks-wiki-mcp — Wiki.js MCP Server"
description: "Servidor MCP que permite a los agentes de IA utilizar una instancia de Wiki.js como base de conocimiento. 29 herramientas (19 lectura + 10 escritura), múltiples mecanismos de seguridad, manejo de errores compatible con LLM."
createdAt: 2026-02-16T13:42:25.666Z
updatedAt: 2026-02-17T10:14:56.358Z
tags: ["ai-agent","knowledge-base","graphql","typescript","wikijs","mcp","claude-code"]
---

> [!NOTE]
> Un servidor MCP que conecta agentes de IA con una instancia de [Wiki.js](https://js.wiki/), permitiéndoles buscar, leer, crear, actualizar y eliminar páginas wiki a través de la API GraphQL de Wiki.js.

> [!WARNING]
> Este artículo fue publicado originalmente en las [Discussions oficiales de Wiki.js](https://github.com/requarks/wiki/discussions) para ayudar a quienes lo necesiten, pero fue eliminado por razones desconocidas, por lo que se reescribe aquí.

## Descripción General

**requarks-wiki-mcp** es un servidor MCP diseñado para que clientes MCP como Claude Code o Claude Desktop puedan utilizar Wiki.js como base de conocimiento.

| Elemento | Valor |
|----------|-------|
| Paquete | `@yowu-dev/requarks-wiki-mcp` |
| Versión | v0.3.0 |
| Licencia | MIT |
| Node.js | 20+ |
| Transporte | stdio (stdin/stdout) |
| GitHub | [uyu423/requarks-wiki-mcp](https://github.com/uyu423/requarks-wiki-mcp) |
| npm | [@yowu-dev/requarks-wiki-mcp](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp) |

### Características Principales

- **29 herramientas MCP**: 19 lectura + 10 escritura
- **Cobertura completa de Wiki.js**: páginas, comentarios, etiquetas, assets, usuarios, navegación, información del sistema
- **Múltiples mecanismos de seguridad**: escritura deshabilitada por defecto, token de confirmación, modo prueba, restricciones de ruta
- **Manejo de errores compatible con LLM**: taxonomía de errores tipada + instrucciones de corrección incluidas
- **Seguridad reforzada**: filtrado de campos sensibles, validación de URL, límites de longitud de entrada, comparación timing-safe de tokens
- **Resiliencia HTTP**: timeout, reintento con backoff exponencial, ID de correlación de solicitudes

## Arquitectura

```mermaid
graph LR
    A[MCP Client] -->|stdio| B[requarks-wiki-mcp]
    B -->|GraphQL| C[Wiki.js]
    B --> D[Safety Layer]
    D --> E{Mutations Enabled?}
    E -->|No| F[Reject]
    E -->|Yes| G{Token Valid?}
    G -->|No| F
    G -->|Yes| H{Path Allowed?}
    H -->|No| F
    H -->|Yes| I{Dry Run?}
    I -->|Yes| J[Preview Only]
    I -->|No| K[Execute Mutation]
    K --> L[Audit Log]
    J --> L
```

## Instalación y Configuración

### Requisitos Previos

1. **Node.js 20+** instalado
2. **Instancia de Wiki.js** accesible
3. **Clave API de Wiki.js (JWT)** creada

### Configuración del Cliente MCP

Agregar al campo `mcpServers` en `~/.claude.json`:

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "npx",
      "args": ["-y", "@yowu-dev/requarks-wiki-mcp@latest"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_MUTATIONS_ENABLED": "true",
        "WIKI_MUTATION_DRY_RUN": "false"
      }
    }
  }
}
```

### Variables de Entorno

| Variable | Requerida | Predeterminado | Descripción |
|----------|-----------|----------------|-------------|
| `WIKI_BASE_URL` | Sí | - | URL base de Wiki.js |
| `WIKI_API_TOKEN` | Sí | - | JWT de clave API de Wiki.js |
| `WIKI_GRAPHQL_PATH` | No | `/graphql` | Ruta del endpoint GraphQL |
| `WIKI_DEFAULT_LOCALE` | No | `en` | Locale predeterminado |
| `WIKI_DEFAULT_EDITOR` | No | `markdown` | Editor predeterminado |
| `WIKI_MUTATIONS_ENABLED` | No | `false` | Habilitar herramientas de escritura |
| `WIKI_MUTATION_CONFIRM_TOKEN` | No | (vacío) | Token de seguridad adicional |
| `WIKI_MUTATION_DRY_RUN` | No | `true` | Modo de prueba |
| `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` | No | (vacío) | Prefijos de ruta permitidos para escritura |
| `WIKI_HTTP_TIMEOUT_MS` | No | `15000` | Timeout HTTP (ms) |
| `WIKI_HTTP_MAX_RETRIES` | No | `2` | Reintentos máximos para fallos de lectura |

## Herramientas de Lectura (19)

### Herramientas de Página

| Herramienta | Descripción |
|-------------|-------------|
| `wikijs_search_pages` | Búsqueda de texto completo en páginas wiki |
| `wikijs_list_pages` | Listar páginas con filtro de locale y ordenamiento |
| `wikijs_get_page_by_path` | Obtener página por ruta + locale |
| `wikijs_get_page_by_id` | Obtener página por ID numérico |
| `wikijs_get_page_tree` | Explorar jerarquía del sitio |
| `wikijs_get_page_history` | Ver historial de ediciones |
| `wikijs_get_page_version` | Obtener contenido de versión específica |
| `wikijs_get_page_links` | Relaciones de enlaces de página |

### Etiquetas, Comentarios y Sistema

| Herramienta | Descripción |
|-------------|-------------|
| `wikijs_list_tags` | Listar todas las etiquetas |
| `wikijs_search_tags` | Buscar etiquetas |
| `wikijs_list_comments` | Listar comentarios de una página |
| `wikijs_get_comment` | Obtener un comentario |
| `wikijs_get_system_info` | Información del sistema |
| `wikijs_get_navigation` | Árbol de navegación |
| `wikijs_get_site_config` | Configuración del sitio |
| `wikijs_list_assets` | Listar assets |
| `wikijs_list_asset_folders` | Listar carpetas de assets |
| `wikijs_get_current_user` | Usuario actual |
| `wikijs_search_users` | Buscar usuarios |

## Herramientas de Escritura (10)

> [!WARNING]
> Las herramientas de escritura solo se habilitan con `WIKI_MUTATIONS_ENABLED=true`.

| Herramienta | Descripción |
|-------------|-------------|
| `wikijs_create_page` | Crear nueva página |
| `wikijs_update_page` | Actualizar página existente |
| `wikijs_delete_page` | Eliminar página |
| `wikijs_move_page` | Mover/renombrar página |
| `wikijs_restore_page` | Restaurar a versión anterior |
| `wikijs_create_comment` | Crear comentario |
| `wikijs_update_comment` | Actualizar comentario |
| `wikijs_delete_comment` | Eliminar comentario |
| `wikijs_update_tag` | Actualizar etiqueta |
| `wikijs_delete_tag` | Eliminar etiqueta |

## Mecanismos de Seguridad de Escritura

4 capas de seguridad para prevenir escrituras no intencionadas:

1. **Deshabilitación global** (predeterminado): `WIKI_MUTATIONS_ENABLED=false`
2. **Token de confirmación**: `WIKI_MUTATION_CONFIRM_TOKEN` requiere valor coincidente
3. **Restricción de ruta**: `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` limita rutas permitidas
4. **Modo de prueba**: `WIKI_MUTATION_DRY_RUN=true` solo devuelve vista previa

Todos los intentos de escritura se registran como JSON estructurado en stderr. La información sensible se reemplaza automáticamente con `[REDACTED]`.

## Guía de Seguridad

> [!CAUTION]
> Mantenga el token API solo en el servidor. Nunca lo exponga a los clientes.

- Comience en modo de solo lectura
- Pruebe primero con modo de prueba
- Use un token de confirmación aleatorio fuerte en producción
- Minimice el alcance de escritura con restricciones de ruta

## Ejemplo de Uso: Crear un Skill de Claude Code

Para usar este servidor MCP de manera más efectiva, se recomienda crear su propio Skill de Claude Code personalizado.

> [!TIP]
> Una muestra de Skill está disponible en [este Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd).

## Documentos Relacionados

- [GitHub Repository](https://github.com/uyu423/requarks-wiki-mcp): github.com/uyu423
- [npm Package](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp): npmjs.com
- [Muestra de Skill Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd): gist.github.com/uyu423
