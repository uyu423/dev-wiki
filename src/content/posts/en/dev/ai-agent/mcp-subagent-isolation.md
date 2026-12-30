---
title: "MCP Subagent Isolation Pattern (Extending the Context7 idea to Atlassian/GitHub)"
description: "A pattern for isolating noisy MCP read tool outputs via subagents, with measured savings (33-94%) and a minimal sample layout"
createdAt: 2026-03-16T16:20:00.712Z
updatedAt: 2026-03-16T16:45:21.674Z
tags: ["context-window","context7","atlassian","progressive-disclosure","read-write-separation","github","mcp","subagent"]
---

> [!NOTE]
> This page summarizes a pattern to prevent MCP tool outputs from "flooding" your main context window, using **subagent isolation + summary/detail modes + read/write separation**.

## Background: Why this pattern is needed

When the main agent calls MCP tools directly, **the full tool response is injected into the main context window**. This typically causes two problems:

1) **Context waste (noise)**
- API responses often contain lots of irrelevant fields (metadata, URL lists, test fixtures, etc.), and that noise keeps accumulating.

2) **Lower information quality (single-response limitation)**
- Real questions are usually composite (e.g., "What are the risky changes in PR #123?"). Raw MCP tools often return only **one endpoint response**.
- You end up calling multiple tools (diff, files, reviews, status) and consume even more context.

## Core idea: Subagent isolation + response distillation

Instead of using the main context as a "storage", **delegate read operations to a subagent running in an isolated context**, and return only a distilled result to the main context.

```text
[Main]  "Check PR #123"
  -> spawn
[Subagent (isolated context)]
  -> Fetch PR metadata
  -> Fetch diff
  -> Fetch file list
  -> Fetch review/comments/status
  -> De-noise + pattern analysis + structuring
  <- Return summary (or full text) only
```

You can think of this as applying the "progressive disclosure" principle from [Context & token management (Korean)](/ko/dev/ai-agent/context-token-management) to the tool layer.

### Read/Write separation (important)

- **Read**: subagent (lookup/search/summarize/normalize)
- **Write**: main agent (comments, state transitions, merges, etc.)

> [!WARNING]
> Giving write capability to a lookup-only subagent increases the blast radius of prompt injection / unintended actions.

## The vibe from Context7

Context7-style documentation lookup tools typically separate **"Resolve"** and **"Fetch"**:

- Step 1: `resolveLibraryId` turns a fuzzy name into a precise library ID
- Step 2: `queryDocs` fetches only what you need using "ID + question"

This is not just for docs; the same idea generalizes to other MCP integrations.

- **Progressive disclosure**: start thin, expand only when needed
- **Actionable payload**: return something the agent can act on (summary/table/checklist) instead of dumping raw JSON

## Applying the same idea to Atlassian/GitHub-style sources

### Example 1) PR review is inherently multi-call
- PR metadata alone is not enough.
- You need diff, changed files, review comments, CI status, etc.

A subagent bundles these into a single "composite lookup" and returns **change summary + risk points + next actions**.

### Example 2) Issues/docs fit the "search -> read" pattern
- Search returns lists/snippets.
- Real answers require reading specific items/sections.

So "Resolve (search) -> Fetch (read detail)" tends to be better for both tokens and quality.

## Why Atlassian/GitHub vendors may not ship an official plugin like this

Here, "upstream" does not mean MCP server repositories. It means a product vendor (e.g., Atlassian/GitHub) shipping an **official plugin** that implements the subagent-isolation pattern.

It is technically feasible, but official distribution often has weak incentives and a much higher maintenance and responsibility burden:

- **Host dependency**: this pattern is deeply tied to a specific host's subagent/skill/command UX. Supporting multiple hosts/runtimes usually means multiple implementations and support matrices.
- **Support & maintenance cost**: you have to track both vendor API changes and host/plugin APIs, plus the heuristics for summary/detail mode switching.
- **Security & liability**: even for read-only flows, unstructured text (issues, docs, comments) can be long and sensitive. Distillation can leak data or misinterpret content, and prompt-injection chains become a vendor responsibility.
- **Auth & compliance**: token scopes, storage/revocation/audit needs vary widely per customer, and adding a distribution channel increases operational complexity.
- **Product strategy**: vendors may prefer to absorb these optimizations into their own UI or first-party assistants rather than publish them as a public plugin.

Complementarily, MCP intentionally focuses on context exchange while leaving **context-budget management (summary/caching/composite lookups)** to hosts and middleware, so this pattern often appears in user/community middleware rather than vendor-official plugins.

## Scope opinion: a middleware pattern for “unstructured information retrieval” MCPs

This idea is especially suitable not for "direct manipulation" (write/actuation) MCPs, but for **any MCP integration whose main purpose is retrieving unstructured information**.

- Unstructured data tends to be long and noisy (metadata, repetition, inconsistent formatting), so main-context contamination happens fast.
- User questions are rarely "show me everything"; they are usually "find the key parts and answer" (search + extract + normalize).

A useful shared template is:

- **Resolve (search/pointer)** → **Fetch (raw content)** → **Extract (relevant parts)** → **Normalize (structure)** → **Return (summary/detail)**

Generic examples:
- docs / wiki pages / guides / runbooks
- issues / tickets / review comments / threads
- logs / events / alerts / diagnostics
- text artifacts stored in files or object storage

The point is not to make the server smarter; it's to have middleware that **manages the context budget**.

## Measured context savings (example)

The table below is an example of comparing **response characters injected into the main context** for "direct MCP calls" vs "subagent-mediated" calls.

| Request type | Direct MCP (approx) | Subagent (approx) | Savings |
|---|---:|---:|---:|
| Docs lookup (routing) | 12,800 chars | 3,800 chars | 70% |
| Docs lookup (hooks) | 15,000 chars | 3,200 chars | 79% |
| Single issue lookup | 1,200 chars | 600 chars | 50% |
| Search (10 results) | 12,000 chars | 1,100 chars | 91% |
| Doc search (5 results) | 3,000 chars | 2,000 chars | 33% |
| PR summary | 14,500 chars | 2,500 chars | 83% |
| PR diff (large) | 30,000 chars | 3,500 chars | 88% |
| Composite PR lookup | 59,500 chars | 3,500 chars | 94% |

Key insight:
- Savings grow with raw response size.
- Composite lookups (chaining multiple calls) often land in 80-95% savings.

### summary vs detail trade-off

- **summary**: best for quick status/overview (larger savings)
- **detail**: best for implementation/review where full text is needed (lower savings but higher task throughput)

## Pros and cons

### Pros
- preserves main context (longer, deeper sessions)
- removes noise and improves readability/decision quality
- improves completeness via composite lookups + pattern analysis

### Cons
- spawn/lookup overhead adds latency
- summary mode can lose details
- more operational complexity (modes, limits, guardrails)

## Practical guardrails

- force subagents to be read-only; keep write actions in main
- make mode switching explicit ("summary", "full text", "diff full")
- set call limits (e.g., 3-5 calls for summary, 6-8 for detail)
- enforce tool prefix allowlists to prevent wrong-server calls
- on auth/connect failures: guide the user; do not loop retries

If the real problem is huge outputs, combining this with a "script/MCP offloading" approach (see [Script/MCP offloading (Korean)](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading)) helps even more.

## Sample setup (prompts/skills/agents/commands)

> [!NOTE]
> Below is a minimal, vendor-neutral sample layout showing how to express this idea.

### 1) Directory structure (plugin packaging)

```text
mcp-subagent-plugins/
  .claude-plugin/
    marketplace.json

  plugins/
    acme-context7/
      .claude-plugin/plugin.json
      commands/docs.md
      skills/context-docs/SKILL.md
      agents/docs-researcher.md

    acme-github/
      .claude-plugin/plugin.json
      commands/pr.md
      skills/github-lookup/SKILL.md
      agents/github-researcher.md

    acme-atlassian/
      .claude-plugin/plugin.json
      commands/jira.md
      commands/confluence.md
      skills/jira-lookup/SKILL.md
      skills/confluence-lookup/SKILL.md
      agents/jira-researcher.md
      agents/confluence-researcher.md
```

Four layers matter:

- `plugin.json`: server connection (transport + auth)
- `commands/*.md`: slash-command UX
- `skills/*/SKILL.md`: auto triggers (routing)
- `agents/*.md`: actual chaining/distillation logic (subagent)

### 2) `.claude-plugin/plugin.json` sample (server connection)

#### (A) HTTP MCP server

```json
{
  "name": "acme-github-plugin",
  "description": "Isolate read-only GitHub lookups via subagents",
  "version": "1.0.0",
  "mcpServers": {
    "acme-github": {
      "type": "http",
      "url": "https://your-mcp-github.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${GITHUB_TOKEN}",
        "Content-Type": "application/json"
      }
    }
  }
}
```

#### (B) stdio MCP server (e.g., Docker/local command)

```json
{
  "name": "acme-context7-plugin",
  "description": "Isolate docs lookup via subagents",
  "version": "1.0.0",
  "mcpServers": {
    "acme-context7": {
      "command": "docker",
      "args": [
        "run",
        "-i",
        "--rm",
        "your-context7-image:latest",
        "node",
        "dist/index.js",
        "--transport",
        "stdio",
        "--api-key",
        "${CONTEXT7_API_KEY}"
      ]
    }
  }
}
```

> [!WARNING]
> Do not hardcode tokens/keys in repo docs. Inject only via environment variables.

### 3) `commands/*.md` sample (slash command)

`plugins/acme-github/commands/pr.md`

```markdown
---
description: Look up a GitHub PR via a subagent
argument-hint: <owner/repo> <pr-number> [query]
---

# /acme-github:pr

Look up a GitHub PR via a subagent to save the main context window.

## Usage

```
/acme-github:pr <owner/repo> &lt;pr-number> [query]
```

## How It Works

1. Spawns a `github-researcher` subagent in a separate context
2. The subagent fetches PR details, diff, and reviews via MCP
3. Returns a concise summary to the main context
```

### 4) `skills/*/SKILL.md` sample (auto trigger + delegation)

`plugins/acme-github/skills/github-lookup/SKILL.md`

```markdown
---
name: github-lookup
description: Auto-activate when GitHub PR/issue/repo lookups are needed (PR URLs, #numbers, owner/repo mentions)
---

When GitHub lookup intent is detected, spawn `github-researcher` in an isolated context and return only a summary to the main context.

## Guidelines

- Never call MCP tools directly from the main context
- Default to summary-only for diffs; use detail mode only when raw text is required
- Any write actions (comments/merge/labels) must be executed by the main agent
```

### 5) `agents/*.md` sample (subagent system prompt)

`plugins/acme-github/agents/github-researcher.md`

```markdown
---
name: github-researcher
description: Lightweight subagent that reads GitHub PR/issue/repo data in an isolated context
model: sonnet
---

## Goals
- In summary mode: minimize output injected into the main context
- In detail mode: include necessary raw text for review/implementation

## Allowed tools
- Only tools with prefix `mcp__acme-github__*`
- Forbid other prefixes

## Response modes

### summary (default)
- core metadata + change summary (<= 5 sentences) + risk points + next actions
- tool-call cap: max 5 calls

### detail
- raw body where needed
- raw diff inside a ```diff code block (for large PRs, include top-N files)
- tool-call cap: max 8 calls

## Hard rules
- Never perform write actions (comments/merge/state changes)
- On failure, provide guidance; do not retry in loops
```

### 6) Main-agent prompt sample (standardize the "contract")

Subagents behave best when you pass an explicit contract:

```text
[REQUEST]
- Target: org/repo PR #123
- Ask: summary + risk points + CI status + unresolved review comments
- Mode: summary
- Constraints: read-only, <= 5 MCP calls, remove noisy fields (URL metadata, etc.)
- Output: (1) Summary (2) Risks (3) Next actions (checklist)
```

> [!TIP]
> Commands/skills are UX. The real core is guardrails inside `agents/*.md` (privileges, tool prefix allowlists, call limits, modes).

## Related

- [MCP Architecture overview](https://modelcontextprotocol.io/docs/concepts/architecture): modelcontextprotocol.io
- [Context7 resolveLibraryId](https://context7.com/docs/agentic-tools/ai-sdk/tools/resolve-library-id): context7.com
- [Context7 queryDocs](https://context7.com/docs/agentic-tools/ai-sdk/tools/query-docs): context7.com
- [Context & token management (Korean)](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
- [Subagent design (Korean)](/ko/dev/ai-agent/claude-code-agent-factory/03-subagent-design): dev/ai-agent/claude-code-agent-factory/03-subagent-design
- [Script/MCP offloading (Korean)](/ko/dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading): dev/ai-agent/claude-code-agent-factory/05-script-and-mcp-offloading
- [requarks-wiki-mcp (Korean)](/ko/dev/ai-agent/requarks-wiki-mcp): dev/ai-agent/requarks-wiki-mcp
- [Claude Code token optimization playbook (Korean)](/ko/tips/claude-code-token-optimization-playbook): tips/claude-code-token-optimization-playbook
