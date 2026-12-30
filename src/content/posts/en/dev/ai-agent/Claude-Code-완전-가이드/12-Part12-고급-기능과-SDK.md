---
title: "Claude Code Guide 12: Advanced features and SDK"
description: "Extended thinking with ultrathink, LSP integration, building agents with the Claude Agent SDK and sharing settings with your team."
createdAt: 2026-02-17T10:13:35.577Z
updatedAt: 2026-02-17T10:13:36.759Z
tags: ["sdk","claude-code"]
series: { id: "claude-code-guide", order: 12 }
---

Covers newer features and developer-facing SDK capabilities.

## 12.1. Extended Thinking (Ado Tip #19)

The `ultrathink` keyword:

> "ultrathink: deeply analyze the pros and cons of this architecture decision"

When you include the `ultrathink` keyword, Claude allocates up to 32k tokens for internal reasoning before answering. This is useful for complex architecture decisions or tricky debugging.

MAX_THINKING_TOKENS setting:

```json
{
  "thinking": {
    "maxTokens": 5000
  }
}
```

If this setting is present, it takes priority over the `ultrathink` keyword.

Using Extended Thinking in the API:

```text
thinking: { type: "enabled", budget_tokens: 5000 }
```

Claude displays step-by-step reasoning in the `thinking` block.

## 12.2. LSP Integration (Ado Tip #31)

Language Server Protocol (LSP) gives Claude IDE-grade code intelligence.

What LSP provides:

* Instant diagnostics: see errors and warnings immediately after each edit
* Code navigation: go-to-definition, find references, hover info
* Language awareness: type information and docs

Practical impact:

> "Refactor this function"

```text
# Without LSP: Claude edits code, and you only discover errors after running
# With LSP: Claude detects type errors as it edits and fixes them immediately
```

## 12.3. Claude Agent SDK (Ado Tip #31)

You can use Claude Code's agent loop, tools, and context management via an SDK.

Build an agent in 10 lines:

```javascript
import { query } from '@anthropic-ai/claude-agent-sdk';

for await (const msg of query({
  prompt: "Generate markdown API docs for all public functions in src/",
  options: {
    allowedTools: ["Read", "Write", "Glob"],
    permissionMode: "acceptEdits"
  }
})) {
  if (msg.type === 'result') console.log("Docs generated:", msg.result);
}
```

Use cases:

* Integrate AI agents into custom CI/CD pipelines
* Embed Claude Code capabilities into internal tools
* Build dedicated agents for specialized workflows

## 12.4. Team Settings and Shared Workflows (Ado Tip #30)

Share team settings:

`.claude/team-settings.json`:

```json
{
  "permissions": {
    "allow": ["Read(src/)", "Write(src/)", "Bash(npm test)"]
  },
  "hooks": {
    "PreToolUse": {
      "command": "bash",
      "args": ["-c", "echo 'Team hook: validating...'"]
    }
  },
  "mcpServers": {
    "company-db": {
      "command": "npx",
      "args": ["@company/db-mcp"]
    }
  }
}
```

Shared workflow:

Commit the `.claude/` folder to your team repository so everyone uses the same configuration.
