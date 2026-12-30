---
title: "Claude Code Guide 05: Git and GitHub workflows"
description: "Automating commit messages and draft PRs, working in parallel with git worktree, reviewing PRs in conversation and auditing approved commands."
createdAt: 2026-02-17T10:17:41.107Z
updatedAt: 2026-02-17T10:17:41.107Z
tags: ["git","claude-code","github"]
series: { id: "claude-code-guide", order: 5 }
---

Claude Code integrates seamlessly with Git and GitHub. Power users leverage this to automate everything from code review to commits to PR creation.

## 5.1. Become a Pro with Git and GitHub CLI (ykdojo Tip #4)

ykdojo built powerful workflows by combining Git and GitHub CLI (`gh`) with Claude Code.

### Auto-generate commit messages

> "Analyze the changes, write an appropriate commit message, and commit it."

```bash
# Claude:
# analyzes git diff
# generates a commit message: "feat: Add user authentication middleware with JWT validation"
# runs: git add . && git commit -m "..."
```

### Auto-create a draft PR

> "Create a draft PR from the current branch. Use a title summarizing the changes and list the key changes in the body."

```bash
# Claude:
# gh pr create --draft --title "..." --body "..."
```

### Use a PR template

If you create `.github/pull_request_template.md`, Claude can use it to fill in PR bodies.

```markdown
## Changes

-

## How to test

-

## Checklist

- [ ] Tests added
- [ ] Docs updated
- [ ] No breaking changes
```

## 5.2. Parallel Branch Work with Git Worktrees (ykdojo Tip #16)

When you need to work on multiple branches at the same time, `git worktree` lets you avoid switching branches and work in parallel.

### What is Git Worktree?

A feature that lets you create multiple working directories in a single repository, each checked out to a different branch.

How to use:

```bash
# Create a worktree
> "Use git worktree to check out feature/auth into ../myapp-feature-auth"

# Claude:
# git worktree add ../myapp-feature-auth feature/auth
```

Workflow example:

1. Terminal tab 1: develop a new feature in `~/projects/myapp-feature-auth`
2. Terminal tab 2: fix an urgent bug in `~/projects/myapp-hotfix`
3. Terminal tab 3: keep main branch in `~/projects/myapp`

ykdojo's advice:

"Worktrees remove context-switching cost. You don't need to reinstall node_modules or rebuild every time you switch branches."

## 5.3. Conversational PR Reviews (ykdojo Tip #26)

Claude Code is more than a code generator: it can be a strong code reviewer.

PR review workflow:

```bash
# 1. Check out a PR
> "Run gh pr checkout 123 and summarize the changes"

# 2. Get a high-level overview
> "Explain what problem this PR solves and what the main changed files are"

# 3. Deep review per file
> "Analyze the changes in src/auth/middleware.ts.
   Check for security issues or performance problems"

# 4. Test coverage
> "Evaluate whether tests are sufficient for these changes"

# 5. Improvement suggestions
> "Is there a more efficient way to implement this logic?"

# 6. Auto-apply improvements
> "Apply the improvements you suggested and run tests"
```

## 5.4. Auditing Approved Commands (ykdojo Tip #33)

Claude Code can auto-approve repetitive commands, but this can be risky.

### cc-safe: a tool to audit risky approvals

ykdojo built `cc-safe` to scan `.claude/settings.json` and detect risky approved commands.

Install and run:

```bash
# install
npm install -g cc-safe

# scan current directory
npx cc-safe .

# scan an entire projects directory
npx cc-safe ~/projects
```

Risk patterns it detects:

```text
sudo, rm -rf, chmod 777
curl | sh, wget | bash
git reset --hard, git push --force
npm publish, docker run --privileged
```

ykdojo's advice:

"Run `cc-safe` once a month to audit approved commands."
