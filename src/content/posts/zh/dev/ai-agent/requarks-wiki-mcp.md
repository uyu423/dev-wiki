---
title: "requarks-wiki-mcp — Wiki.js MCP Server"
description: "让 AI 代理把 Wiki.js 实例当作知识库使用的 MCP 服务器，提供 19 个读取工具和 10 个写入工具、多层写入安全机制以及对 LLM 友好的错误处理。"
createdAt: 2026-02-16T13:42:23.412Z
updatedAt: 2026-02-16T13:42:23.412Z
tags: ["mcp","wikijs","typescript","graphql","knowledge-base","ai-agent","claude-code"]
---

> [!NOTE]
> 将[Wiki.js](https://js.wiki/)实例桥接为AI代理的知识库的MCP服务器。\
> AI代理可以通过Wiki.js GraphQL API搜索、查看、创建、更新和删除维基页面。

> [!WARNING]
> 本文最初发布在[Wiki.js官方Discussions](https://github.com/requarks/wiki/discussions)上，旨在帮助有需要的人，但因不明原因被删除，因此在此重新发布。

## 概述

**requarks-wiki-mcp**是一个MCP服务器，专为Claude Code或Claude Desktop等MCP客户端设计，使其能够将Wiki.js用作知识库。

| 项目 | 值 |
|------|------|
| 包名 | `@yowu-dev/requarks-wiki-mcp` |
| 版本 | v0.3.0 |
| 许可证 | MIT |
| Node.js | 20+ |
| 传输方式 | stdio (stdin/stdout) |
| GitHub | [uyu423/requarks-wiki-mcp](https://github.com/uyu423/requarks-wiki-mcp) |
| npm | [@yowu-dev/requarks-wiki-mcp](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp) |

### 主要特点

- **29个MCP工具**：读取19个 + 写入10个
- **全面的Wiki.js覆盖**：页面、评论、标签、资产、用户、导航、系统信息
- **多层安全机制**：写入默认禁用、确认令牌、试运行、路径限制
- **LLM友好的错误处理**：类型化错误分类 + 修复指南
- **安全加固**：敏感字段过滤、URL验证、输入长度限制、timing-safe令牌比较
- **HTTP弹性**：超时、指数退避重试、请求关联ID

## 架构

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

## 安装与配置

### 前提条件

1. 安装**Node.js 20+**
2. **Wiki.js实例**可访问
3. 创建**Wiki.js API密钥(JWT)**

### MCP客户端配置

在`~/.claude.json`的`mcpServers`字段中添加：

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

### 环境变量

| 变量 | 必需 | 默认值 | 说明 |
|------|------|--------|------|
| `WIKI_BASE_URL` | 是 | - | Wiki.js基础URL |
| `WIKI_API_TOKEN` | 是 | - | Wiki.js API密钥JWT |
| `WIKI_GRAPHQL_PATH` | 否 | `/graphql` | GraphQL端点路径 |
| `WIKI_DEFAULT_LOCALE` | 否 | `en` | 默认语言 |
| `WIKI_DEFAULT_EDITOR` | 否 | `markdown` | 默认编辑器 |
| `WIKI_MUTATIONS_ENABLED` | 否 | `false` | 启用写入工具 |
| `WIKI_MUTATION_CONFIRM_TOKEN` | 否 | (空) | 写入安全令牌 |
| `WIKI_MUTATION_DRY_RUN` | 否 | `true` | 试运行模式 |
| `WIKI_ALLOWED_MUTATION_PATH_PREFIXES` | 否 | (空) | 允许写入的路径前缀 |
| `WIKI_HTTP_TIMEOUT_MS` | 否 | `15000` | HTTP超时(ms) |
| `WIKI_HTTP_MAX_RETRIES` | 否 | `2` | 读取失败最大重试次数 |

## 读取工具 (19个)

### 页面工具

| 工具 | 说明 |
|------|------|
| `wikijs_search_pages` | 全文搜索维基页面 |
| `wikijs_list_pages` | 按语言和排序列出页面 |
| `wikijs_get_page_by_path` | 按路径+语言获取页面 |
| `wikijs_get_page_by_id` | 按ID获取页面 |
| `wikijs_get_page_tree` | 浏览站点层次结构 |
| `wikijs_get_page_history` | 查看编辑历史 |
| `wikijs_get_page_version` | 获取特定版本 |
| `wikijs_get_page_links` | 页面链接关系 |

### 标签、评论和系统工具

| 工具 | 说明 |
|------|------|
| `wikijs_list_tags` | 列出所有标签 |
| `wikijs_search_tags` | 搜索标签 |
| `wikijs_list_comments` | 列出页面评论 |
| `wikijs_get_comment` | 获取单个评论 |
| `wikijs_get_system_info` | 系统信息 |
| `wikijs_get_navigation` | 导航树 |
| `wikijs_get_site_config` | 站点配置 |
| `wikijs_list_assets` | 资产列表 |
| `wikijs_list_asset_folders` | 资产文件夹列表 |
| `wikijs_get_current_user` | 当前用户 |
| `wikijs_search_users` | 搜索用户 |

## 写入工具 (10个)

> [!WARNING]
> 写入工具仅在`WIKI_MUTATIONS_ENABLED=true`时启用。

| 工具 | 说明 |
|------|------|
| `wikijs_create_page` | 创建新页面 |
| `wikijs_update_page` | 更新页面 |
| `wikijs_delete_page` | 删除页面 |
| `wikijs_move_page` | 移动/重命名页面 |
| `wikijs_restore_page` | 恢复到之前版本 |
| `wikijs_create_comment` | 创建评论 |
| `wikijs_update_comment` | 更新评论 |
| `wikijs_delete_comment` | 删除评论 |
| `wikijs_update_tag` | 更新标签 |
| `wikijs_delete_tag` | 删除标签 |

## 写入安全机制

防止意外写入的4层安全机制：

1. **全局禁用**（默认）：`WIKI_MUTATIONS_ENABLED=false`
2. **确认令牌**：设置`WIKI_MUTATION_CONFIRM_TOKEN`后需匹配
3. **路径限制**：`WIKI_ALLOWED_MUTATION_PATH_PREFIXES`限制可写路径
4. **试运行**：`WIKI_MUTATION_DRY_RUN=true`仅返回预览

所有写入尝试以JSON格式记录到stderr审计日志。敏感信息自动`[REDACTED]`处理。

## 安全指南

> [!CAUTION]
> API令牌仅在服务器端保存，不要暴露给客户端。

- 从只读开始
- 先用试运行测试
- 生产环境使用强随机确认令牌
- 用路径限制最小化写入范围

## 使用示例：创建Claude Code Skill

为了更有效地使用此MCP服务器，建议创建适合自己环境的Claude Code Skill。

> [!TIP]
> Skill示例可在[此Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd)查看。

## 相关文档

- [GitHub Repository](https://github.com/uyu423/requarks-wiki-mcp): github.com/uyu423
- [npm Package](https://www.npmjs.com/package/@yowu-dev/requarks-wiki-mcp): npmjs.com
- [Skill示例 Gist](https://gist.github.com/uyu423/e963c6a9b844440b31fa8a99ee6852fd): gist.github.com/uyu423
