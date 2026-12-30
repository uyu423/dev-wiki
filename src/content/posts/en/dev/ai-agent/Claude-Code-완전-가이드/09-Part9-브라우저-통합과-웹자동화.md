---
title: "Claude Code Guide 09: Browser and web automation"
description: "Control a browser with the Chrome extension or Playwright MCP to reproduce bugs and run end-to-end tests, with Gemini CLI as a fallback."
createdAt: 2026-02-17T10:18:43.355Z
updatedAt: 2026-02-17T10:18:44.491Z
tags: ["claude-code","browser","playwright"]
series: { id: "claude-code-guide", order: 9 }
---

Claude Code can directly control a browser to perform web scraping, UI testing, and debugging.

## 9.1. Native Browser Integration (Ado Tip #21)

Claude Code integrates directly with Chrome and can control and interact with it.

Install the Chrome extension:

1. visit https://claude.ai/chrome
2. install the Chrome extension
3. run Claude Code: `claude --chrome`

Possible tasks:

* navigate pages
* click buttons and fill forms
* read console errors
* inspect DOM
* take screenshots

Practical example: reproduce and fix a bug

> "Go to localhost:3000 and click the login button. Check the console for errors, and if there are any, fix the code."

```text
# Claude:
# 1. opens localhost:3000
# 2. finds and clicks the login button
# 3. checks console error: "Uncaught TypeError: Cannot read property 'email' of undefined"
# 4. finds the relevant code
# 5. fixes with optional chaining: user?.email
# 6. reloads the page to verify
```

Ado's advice:

"'Fix the bug and verify it works' can now be a single prompt."

## 9.2. Playwright MCP (Ado Tip #22)

When native browser integration is insufficient for dynamic sites, use Playwright MCP.

Install:

```bash
claude mcp add -s user playwright npx @playwright/mcp@latest
```

Benefits of Playwright:

* headless browser support (run in background)
* multi-browser support (Chrome, Firefox, Safari)
* intercept network requests
* automate file downloads

Practical example: automate E2E tests

> "Using Playwright, test the full user journey:
> 1. sign up
> 2. log in
> 3. search products
> 4. add to cart
> 5. checkout\
> Save a screenshot at each step."

## 9.3. Using Gemini CLI as an Alternative (ykdojo Tip #11)

If a site blocks Claude's native browser or Playwright, Gemini CLI can be a fallback.

Install Gemini CLI:

```bash
npm install -g @google/generative-ai-cli
export GOOGLE_API_KEY=your_api_key
```

Reddit research workflow ykdojo uses:

```bash
# 1. Instruct Claude
> "Use Gemini CLI to find and summarize posts about 'Claude Code' on r/programming"

# 2. Claude runs Gemini CLI in a tmux session
# 3. Gemini crawls and analyzes Reddit
# 4. returns results to Claude
# 5. Claude summarizes and organizes
```

Multi-model orchestration:

> "Write this code with Claude Opus, get a code review from Gemini, then do final optimization with GPT-4"

ykdojo's advice:

"The key is Claude Code's smooth UI/UX. Instead of manually switching CLIs and copy-pasting, Claude Code becomes the central interface that orchestrates everything."
