---
title: "MCP 子代理隔离模式（将 Context7 的思路扩展到 Atlassian/GitHub）"
description: "通过子代理隔离减少读类 MCP 工具输出噪音（33-94% 节省）并概述可复用的中间层模式"
createdAt: 2026-03-16T16:20:00.843Z
updatedAt: 2026-03-16T16:45:21.683Z
tags: ["mcp","github","atlassian","context-window","subagent","progressive-disclosure","context7","read-write-separation"]
---

> [!NOTE]
> 本文总结一种防止 MCP 工具输出“淹没”主上下文窗口的模式：**子代理隔离 + 摘要/全文模式 + 读写分离**。

## 背景：为什么需要这个模式

当主代理直接调用 MCP 工具时，**工具返回的完整响应会被注入到主上下文窗口**。常见会带来两类问题：

1) **上下文浪费（噪音）**
- API 响应往往包含大量无关字段（元数据、URL 列表、测试 fixture 等），噪音会持续累积。

2) **信息质量下降（单次响应的局限）**
- 真实问题通常是复合型的（例如“PR #123 有哪些风险变化？”）。而原始 MCP 工具经常只返回**单个端点**。
- 于是你不得不额外调用 diff/文件列表/评论/状态，进一步消耗上下文。

## 核心思路：子代理隔离 + 结果蒸馏

不要把主上下文当作“存储”，而是把读操作放到隔离上下文的子代理中执行，只把蒸馏后的结果带回主上下文。

```text
[Main]  “帮我看 PR #123”
  -> spawn
[Subagent（隔离上下文）]
  -> PR 元信息
  -> diff
  -> 文件列表
  -> review/评论/状态
  -> 去噪 + 模式分析 + 结构化
  <- 只返回摘要（或全文）
```

这可以视为把 [上下文/Token 管理（韩文）](/ko/dev/ai-agent/context-token-management) 的“progressive disclosure”原则下沉到工具层。

### 读写分离（重要）

- **Read**：子代理（查找/获取/摘要/规范化）
- **Write**：主代理（评论、状态变更、合并等）

> [!WARNING]
> 给“只读查询”子代理写能力，会放大 prompt injection 或误操作的影响范围。

## 从 Context7 获得的“味道”

Context7 风格的文档检索通常把 **Resolve** 和 **Fetch** 分开：

- 第一步：`resolveLibraryId` 将模糊名称解析为精确的库 ID
- 第二步：`queryDocs` 用“ID + 问题”只拉取所需内容

这种结构不仅适用于文档，也可以推广到其他 MCP 集成。

- **渐进披露（progressive disclosure）**：先薄后厚，按需扩展
- **可行动的输出（actionable payload）**：返回摘要/表格/清单，而不是堆一大块原始 JSON

## 应用于 Atlassian/GitHub 类信息源

### 示例 1）PR 审阅天然是多调用
- 仅 PR 元信息不够。
- 需要 diff、变更文件、审阅评论、CI 状态等。

子代理可以把这些打包成一次“复合查询”，返回 **变更摘要 + 风险点 + 下一步行动**。

### 示例 2）Issue/文档更适合“搜索 -> 阅读”
- 搜索返回列表/片段。
- 真正回答需要读具体条目/章节。

因此“Resolve（搜索）-> Fetch（读取详情）”往往兼顾 token 与质量。

## 为什么 Atlassian/GitHub 这类产品厂商可能不会提供带该模式的官方插件

这里的“upstream”并不是指 MCP server 仓库，而是指 Atlassian/GitHub 这类产品厂商发布一个实现“子代理隔离”模式的 **官方插件**。

技术上完全可行，但官方发布往往激励不足，且维护与责任成本显著更高：

- **Host 依赖**：该模式深度绑定某个 host 的 subagent/skill/command UX。要支持多个 host/运行时，通常需要多套实现与支持矩阵。
- **支持与维护成本**：不仅要跟随厂商 API 变化，还要跟随 host 的插件 API 变化，以及摘要/全文模式切换的启发式策略。
- **安全与责任**：即使是 read-only，非结构化文本（issue、文档、评论）也可能很长且敏感。蒸馏/摘要可能导致泄露或误解读，prompt injection 链式风险更容易被归因到厂商。
- **认证与合规**：不同客户对 token scope、存储/撤销/审计要求差异很大，再加上分发渠道会显著抬高运维复杂度。
- **产品策略**：厂商可能更倾向把这类优化吸收到自身 UI 或第一方助手里，而不是作为公共插件对外发布。

此外，MCP 本身聚焦“上下文交换”，并刻意把 **上下文预算管理（摘要/缓存/复合查询）** 交给 host/中间层，因此该模式更常以用户/社区 middleware 的形式出现，而不是厂商官方插件。

## 适用范围观点：面向“非结构化信息获取”的 MCP 中间层

这个想法更适合 **以非结构化信息获取（read）为主的 MCP 集成**，而不是直接操控/写入（write/actuation）的场景。

- 非结构化数据通常又长又噪，主上下文污染很快。
- 大多数问题是“找关键点并回答”，需要搜索+抽取+规范化。

通用模板：

- **Resolve（搜索/指针）** → **Fetch（原文）** → **Extract（抽取）** → **Normalize（结构化）** → **Return（summary/detail）**

通用例子：
- 文档/维基/指南/运行手册
- issue/工单/评论/线程
- 日志/事件/告警/诊断信息
- 文件或对象存储中的文本产物

关键不是让 server 更聪明，而是让中间层 **管理上下文预算**。

## 量化：上下文节省（示例）

以“注入主上下文的字符数”对比直接调用 vs 子代理中转。

| 类型 | 直接 MCP | 子代理 | 节省 |
|---|---:|---:|---:|
| 文档（routing） | 12,800 字符 | 3,800 字符 | 70% |
| 文档（hooks） | 15,000 字符 | 3,200 字符 | 79% |
| 单条 issue | 1,200 字符 | 600 字符 | 50% |
| 搜索（10 条） | 12,000 字符 | 1,100 字符 | 91% |
| 文档搜索（5 条） | 3,000 字符 | 2,000 字符 | 33% |
| PR 摘要 | 14,500 字符 | 2,500 字符 | 83% |
| PR diff（大） | 30,000 字符 | 3,500 字符 | 88% |
| PR 复合查询 | 59,500 字符 | 3,500 字符 | 94% |

### summary vs detail 取舍

- **summary**：适合状态/概览
- **detail**：适合实现/代码审阅需要原文

## 优缺点

### 优点
- 节省主上下文（更长更深的会话）
- 去噪提高可读性与决策质量
- 复合查询 + 模式分析让信息更完整

### 缺点
- spawn/查询带来延迟
- summary 可能丢信息
- 运维复杂度增加（模式/限额/护栏）

## 实战护栏

- 子代理只读；写操作留在主代理
- 明确模式切换
- 设置调用次数上限
- 用 tool prefix allowlist 防止误调用
- 认证/连接错误给出指引，避免无限重试

## 参考

- [MCP Architecture overview](https://modelcontextprotocol.io/docs/concepts/architecture): modelcontextprotocol.io
- [Context7 resolveLibraryId](https://context7.com/docs/agentic-tools/ai-sdk/tools/resolve-library-id): context7.com
- [Context7 queryDocs](https://context7.com/docs/agentic-tools/ai-sdk/tools/query-docs): context7.com
- [上下文/Token 管理（韩文）](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
