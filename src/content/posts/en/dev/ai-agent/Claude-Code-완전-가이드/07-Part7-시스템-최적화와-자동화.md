---
title: "Claude Code Guide 07: Optimization and automation"
description: "Slimming the system prompt, backing off during long jobs, running commands and agents in the background and using headless mode in CI/CD."
createdAt: 2026-02-17T10:18:43.351Z
updatedAt: 2026-02-17T10:18:43.351Z
tags: ["claude-code","automation"]
series: { id: "claude-code-guide", order: 7 }
---

Power users optimize Claude Code itself and automate repetitive work to push productivity to the limit.

## 7.1. Slimming the System Prompt (ykdojo Tip #15)

Claude Code's behavior is driven by a massive system prompt that can be tens of thousands of tokens. ykdojo successfully reduced it from ~19k tokens to under 10k by patching it.

Why reduce the system prompt?

* fit more code files and chat history into the context
* faster responses (fewer tokens to process)
* lower cost (fewer tokens consumed)

ykdojo's 58 patches targeted:

1. verbose examples: unnecessarily long examples in tool docs
2. repeated instructions: the same guidance repeated across multiple places
3. excessive safety warnings: warnings repeated too frequently
4. rarely used tool docs: long descriptions for tools rarely used

How to apply patches:

```bash
# clone ykdojo repo
git clone https://github.com/ykdojo/claude-code-tips.git
cd claude-code-tips

# run patch script
./scripts/apply-patches.sh
```

Warning: expert territory

If you patch the system prompt incorrectly, Claude's performance can degrade severely.

## 7.2. Manual Exponential Backoff for Long-Running Work (ykdojo Tip #17)

When delegating long-running work to Claude, use an exponential backoff strategy.

```text
check after 1m -> 2m -> 4m -> 8m -> ...
```

## 7.3. Running bash commands and agents in the background (ykdojo Tip #36)

### Ctrl+B: send to background

Press `Ctrl+B` while a command is running to send it to the background.

### Parallel subagents

> "I need to analyze a large codebase. Run 3 subagents in the background and have each analyze a different module."

```text
# Claude:
# - Agent 1: analyze /src/auth
# - Agent 2: analyze /src/api
# - Agent 3: analyze /src/database
# runs them in parallel
```

## 7.4. Automation of Automation (ykdojo Tip #41)

ykdojo calls this "automation of automation."

ykdojo's automation journey:

1. Level 0: copy code from ChatGPT and paste into terminal
2. Level 1: build a ChatGPT plugin (Kaguya) to auto-run
3. Level 2: use Claude Code for terminal integration
4. Level 3: build a voice transcription system to automate typing
5. Level 4: use CLAUDE.md to automate repeated instructions
6. Level 5: use custom slash commands to automate workflows
7. Level 6: use Skills to automate Claude's automatic judgment
8. Level 7: use Hooks to automatically enforce rules

ykdojo's philosophy:

"Repeating something 2-3 times is fine. But if you repeat it more than that, find a way to automate it. And automate the automation process itself."

## 7.5. CI/CD Integration with Headless Mode (Ado Tip #30)

Claude Code can be integrated into CI/CD pipelines as a powerful CLI tool.

Headless mode:

```bash
# basic
claude -p "Fix the lint errors"

# pipeline integration
git diff | claude -p "Explain these changes"

# JSON output
echo "Review this PR" | claude -p --json
```

GitHub Actions example:

`.github/workflows/claude-review.yml`:

```yaml
name: Claude Code Review
on:
  pull_request:
    types: [opened, synchronize]
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Install Claude Code
        run: curl -fsSL https://claude.ai/install.sh | sh

      - name: Review PR
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
        run: |
          git diff origin/main...HEAD | \
          claude -p "Review this PR and identify potential issues" \
          > review.md

      - name: Comment on PR
        uses: actions/github-script@v6
        with:
          script: |
            const fs = require('fs');
            const review = fs.readFileSync('review.md', 'utf8');
            github.rest.issues.createComment({
              issue_number: context.issue.number,
              owner: context.repo.owner,
              repo: context.repo.repo,
              body: review
            });
```

Ado's advice:

"Headless mode integrates AI into your pipeline. The `-p` flag runs non-interactively and writes directly to stdout."
