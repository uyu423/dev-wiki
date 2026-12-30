---
title: "requarks-wiki-mcp — Wiki.js MCP Server"
description: "An MCP server that enables AI agents to use a Wiki.js instance as a knowledge base. 29 tools (19 read + 10 write), 3 built-in resources, multi-layer safety gates, LLM-friendly error handling."
createdAt: 2026-02-16T13:42:18.794Z
updatedAt: 2026-02-17T10:14:50.322Z
tags: ["wikijs","ai-agent","mcp","knowledge-base","graphql","typescript","claude-code"]
---

> [!NOTE]
> An MCP server that bridges AI agents to a [Wiki.js](https://js.wiki/) instance, enabling them to search, read, create, update, and delete wiki pages via the Wiki.js GraphQL API.

> [!WARNING]
> This article was originally posted on [Wiki.js official Discussions](https://github.com/requarks/wiki/discussions) to help those who need it, but it was deleted for unknown reasons, so it is rewritten here.

## Overview

**requarks-wiki-mcp** is an MCP server designed to let MCP clients like Claude Code or Claude Desktop use Wiki.js as a knowledge base.

| Item | Value |
|------|-------|
| Package | `@yowu-dev/requarks-wiki-mcp` |
| Version | v0.3.1 |
| License | MIT |
| Node.js | 20+ |
| Transport | stdio (stdin/stdout) |
| GitHub | [uyu423/requarks-wiki-mcp](https://github.com/uyu423/requarks-wiki-mcp) |
| npm | [@yowu-dev/requarks-wiki-mcp](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp) |

### Key Features

- **29 MCP tools**: 19 read + 10 write
- **Comprehensive Wiki.js coverage**: pages, comments, tags, assets, users, navigation, system info
- **Multi-layer safety gates**: mutations disabled by default, confirm token, dry-run, path restrictions
- **LLM-friendly error handling**: typed error taxonomy + fix instructions included
- **Security hardening**: sensitive field filtering, URL validation, input length limits, timing-safe token comparison
- **HTTP resilience**: timeout, exponential backoff retry, request correlation ID

## Architecture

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

### Project Structure

```
requarks-wiki-mcp/
├── src/
│   ├── index.ts              # Bootstrap: config → ctx → register tools → connect
│   ├── types.ts              # Shared types: WikiConfig, ToolContext, ToolModule
│   ├── config.ts             # Env parsing: loadConfig() → WikiConfig
│   ├── errors.ts             # Error taxonomy (WikiError hierarchy) + LLM formatting
│   ├── graphql.ts            # GraphQL client factory (timeout + retry)
│   ├── safety.ts             # Mutation guards + path normalization + audit logging
│   ├── resources/            # MCP resources (markdown guide, mermaid guide, permissions guide)
│   └── tools/                # One file per tool (29 total)
│       ├── registry.ts       # Exports allTools[] (single import for bootstrap)
│       ├── searchPages.ts    # wikijs_search_pages
│       ├── createPage.ts     # wikijs_create_page (mutation)
│       └── ...               # Remaining 27 tools
├── test/                     # node:test based tests
├── dist/                     # Build output
└── package.json              # ESM, Node >=20
```

## Installation & Setup

### Prerequisites

1. **Node.js 20+** installed
2. **Wiki.js instance** reachable
3. **Wiki.js API key (JWT)** created
   - Go to `Administration → API` in Wiki.js admin
   - Enable API access and create an API key

### MCP Client Configuration

To use with Claude Code, add it to the `mcpServers` field in `~/.claude.json`.

> [!WARNING]
> Claude Code loads MCP servers from `~/.claude.json`. `~/.claude/.mcp.json` and `settings.json`'s `mcpServers` are ignored.

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "npx",
      "args": ["-y", "@yowu-dev/requarks-wiki-mcp@latest"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_GRAPHQL_PATH": "/graphql",
        "WIKI_DEFAULT_LOCALE": "en",
        "WIKI_DEFAULT_EDITOR": "markdown",
        "WIKI_MUTATIONS_ENABLED": "true",
        "WIKI_MUTATION_CONFIRM_TOKEN": "",
        "WIKI_MUTATION_DRY_RUN": "false",
        "WIKI_ALLOWED_MUTATION_PATH_PREFIXES": "",
        "WIKI_HTTP_TIMEOUT_MS": "15000",
        "WIKI_HTTP_MAX_RETRIES": "2"
      }
    }
  }
}
```

### Register via Local Build

You can also run it directly from a local build without npm publish.

```bash
git clone https://github.com/uyu423/requarks-wiki-mcp.git
cd requarks-wiki-mcp
npm install && npm run build
```

```json
{
  "mcpServers": {
    "wikijs": {
      "command": "node",
      "args": ["/absolute/path/to/requarks-wiki-mcp/dist/index.js"],
      "env": {
        "WIKI_BASE_URL": "https://wiki.your-domain.dev",
        "WIKI_API_TOKEN": "your_wikijs_api_key_jwt",
        "WIKI_MUTATIONS_ENABLED": "true"
      }
    }
  }
}
```

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `WIKI_BASE_URL` | Yes | - | Wiki.js base URL |
| `WIKI_API_TOKEN` | Yes | - | Wiki.js API key JWT |
| `WIKI_GRAPHQL_PATH` | No | `/graphql` | GraphQL endpoint path |
| `WIKI_DEFAULT_LOCALE` | No | `en` | Default locale |
| `WIKI_DEFAULT_EDITOR` | No | `markdown` | Default editor |
| `WIKI_MUTATIONS_ENABLED` | No | `false` | Enable write tools |
| `WIKI_MUTATION_CONFIRM_TOKEN` | No | (empty) | Extra safety gate token |
| `WIKI_MUTATION_DRY_RUN` | No | `true` | Dry-run mode (preview only) |
| `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` | No | (empty) | Allowed write path prefixes (comma-separated) |
| `WIKI_HTTP_TIMEOUT_MS` | No | `15000` | HTTP timeout (ms) |
| `WIKI_HTTP_MAX_RETRIES` | No | `2` | Max retries for read failures |

## Read Tools (19)

### Page Tools

| Tool | Description |
|------|-------------|
| `wikijs_search_pages` | Full-text search across wiki pages |
| `wikijs_list_pages` | List pages with locale filter and sorting |
| `wikijs_get_page_by_path` | Get page content by path + locale |
| `wikijs_get_page_by_id` | Get page content by numeric ID |
| `wikijs_get_page_tree` | Browse site hierarchy (folders/pages/all) |
| `wikijs_get_page_history` | View page edit history |
| `wikijs_get_page_version` | Get a specific version's full content |
| `wikijs_get_page_links` | Get page link relationships (knowledge graph) |

### Tag Tools

| Tool | Description |
|------|-------------|
| `wikijs_list_tags` | List all tags |
| `wikijs_search_tags` | Search tags matching a query |

### Comment Tools

| Tool | Description |
|------|-------------|
| `wikijs_list_comments` | List all comments for a page |
| `wikijs_get_comment` | Get a single comment by ID |

### System & Other Tools

| Tool | Description |
|------|-------------|
| `wikijs_get_system_info` | Wiki.js version, DB type, usage stats |
| `wikijs_get_navigation` | Navigation tree structure |
| `wikijs_get_site_config` | Site configuration (non-sensitive fields) |
| `wikijs_list_assets` | List assets |
| `wikijs_list_asset_folders` | List asset folders |
| `wikijs_get_current_user` | Current authenticated user profile |
| `wikijs_search_users` | Search users |

## Write Tools (10)

> [!WARNING]
> Write tools are only enabled when `WIKI_MUTATIONS_ENABLED=true`.

### Page Mutations

| Tool | Description |
|------|-------------|
| `wikijs_create_page` | Create a new page with content, tags, metadata |
| `wikijs_update_page` | Update an existing page |
| `wikijs_delete_page` | Delete a page |
| `wikijs_move_page` | Move/rename a page |
| `wikijs_restore_page` | Restore to a previous version |

### Comment Mutations

| Tool | Description |
|------|-------------|
| `wikijs_create_comment` | Create a comment on a page |
| `wikijs_update_comment` | Update a comment |
| `wikijs_delete_comment` | Delete a comment |

### Tag Mutations

| Tool | Description |
|------|-------------|
| `wikijs_update_tag` | Update a tag's slug/title |
| `wikijs_delete_tag` | Delete a tag from all pages |

## Mutation Safety Gates

This MCP server provides 4-layer safety gates to prevent unintended writes.

### Layer 1: Global Disable (Default)

`WIKI_MUTATIONS_ENABLED` defaults to `false`, blocking all write tools unless explicitly enabled.

### Layer 2: Confirm Token

When `WIKI_MUTATION_CONFIRM_TOKEN` is set, all write calls require a matching `confirm` value. Uses timing-safe comparison to prevent timing attacks.

### Layer 3: Path Restrictions

`WIKI_ALLOWED_MUTATION_PATH_PREFIXES` restricts which paths allow writes. Example: setting `dev,tips` only allows writes under `dev/` and `tips/`.

### Layer 4: Dry-Run Mode

When `WIKI_MUTATION_DRY_RUN=true` (default), writes return a preview instead of executing.

### Audit Logging

All mutation attempts (including dry-run) are logged as structured JSON to stderr. Sensitive information (API tokens, etc.) is automatically `[REDACTED]`.

## Error Handling

Provides typed error taxonomy with fix instructions so LLMs can self-diagnose issues.

| Error Class | Code | Description |
|-------------|------|-------------|
| `WikiAuthError` | 401 | API token authentication failed |
| `WikiForbiddenError` | 403 | Insufficient permissions (6008~6013) |
| `WikiNotFoundError` | 404 | Page/comment not found |
| `WikiValidationError` | 422 | Input validation failed |
| `WikiTransientError` | 5xx | Temporary server error |
| `WikiRateLimitedError` | 429 | Rate limit exceeded |
| `WikiMutationDisabledError` | - | Mutations disabled |
| `WikiInvalidTokenError` | - | Confirm token mismatch |
| `WikiPathNotAllowedError` | - | Path not in allowed prefixes |

## Recommended API Key Permissions

### Read-Only Use

- `read:pages`, `read:source`
- `read:comments`
- Page rules allowing those permissions for intended paths/locales

### Read+Write Use

- `read:pages`, `read:source`, `write:pages`
- `manage:pages` or `delete:pages` (for delete/move)
- `read:comments`, `write:comments`, `manage:comments`
- `manage:system` (for tag management)

## MCP Resources

This server provides 3 built-in resources. LLMs can read these resources to self-resolve Wiki.js markdown syntax, diagram authoring, or permission issues.

| Resource URI | Description |
|------------|-------------|
| `wikijs://markdown-guide` | Wiki.js markdown syntax guide (CommonMark/GFM + extensions) |
| `wikijs://mermaid-guide` | Mermaid 8.8.2 diagram syntax guide for Wiki.js (9 supported diagram types, unsupported feature warnings, version restrictions) |
| `wikijs://api-permissions-guide` | API permission model, error codes, self-diagnosis guide |

## Usage Example: Creating a Claude Code Skill

To use this MCP server more effectively, it is recommended to create your own custom Claude Code Skill tailored to your environment.

By defining wiki structure, path rules, content style guides, and related document auto-linking in a system prompt through a Skill, the AI agent can manage your wiki much more systematically.

> [!TIP]
> A Skill sample is available at [this Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd).

### Example Skill Directory Structure

```
~/.claude/skills/wiki-knowledge-manager/
├── skill.md    # Skill definition (system prompt)
└── ...
```

## Security Guide

> [!CAUTION]
> Keep the API token server-side only. Never expose it to clients.

- **Start read-only**: Keep `WIKI_MUTATIONS_ENABLED=false`
- **Dry-run first**: Test with `WIKI_MUTATION_DRY_RUN=true` before enabling writes
- **Set confirm token**: Use a strong random `WIKI_MUTATION_CONFIRM_TOKEN` in production
- **Restrict paths**: Minimize write scope with `WIKI_ALLOWED_MUTATION_PATH_PREFIXES`
- **Sensitive field filtering**: `wikijs_get_system_info` auto-excludes `dbHost`, `configFile`, etc.
- **Input length limits**: `scriptJs`/`scriptCss` fields are limited to 10,000 chars

## Known Wiki.js API Issues

- `pages.tree` mode must be passed as GraphQL enum (`FOLDERS`, `PAGES`, `ALL`)
- `pages.history` paginates with `offsetPage`/`offsetSize` (not `offset`/`limit`)
- Mutation response `locale` field returns null — do not request it
- `update` with undefined `tags` crashes Wiki.js with `.map()` error (always pass `[]`)
- `update` with null `description` is rejected (use undefined or a string value)

## Related Documents

- [GitHub Repository](https://github.com/uyu423/requarks-wiki-mcp): github.com/uyu423
- [npm Package](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp): npmjs.com
- [Skill Sample Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd): gist.github.com/uyu423
