---
title: "Claude Code Guide 01: The agentic developer mindset"
description: "Breaking big problems into small ones, choosing between plan mode and YOLO mode, and strategies for keeping the context under control."
createdAt: 2026-02-17T10:14:42.725Z
updatedAt: 2026-02-17T10:14:42.725Z
tags: ["claude-code"]
series: { id: "claude-code-guide", order: 1 }
---

To use Claude Code effectively, the first thing you need is not a technical trick, but a mindset shift. We are no longer developers writing code alone. We are agentic developers working with a powerful AI partner.

## 1.1. The First Step to Conquering Big Problems: Decompose and Conquer (ykdojo Tip #3)

Hackathon winner ykdojo repeatedly emphasizes that the core of successful AI collaboration is the ability to break down a big problem into smaller pieces. This is an important principle in traditional software engineering, but it becomes even more decisive when collaborating with AI, because AI performs best when given clear and concrete instructions.

**Bad approach:**

> "Build me a login page."

A vague request like this gives AI too much decision-making power and increases the chance it goes in a direction you didn't want.

**Agentic developer approach:**

1. "Design a database schema for the user model. I need fields: username, email, password_hash, created_at, updated_at."
2. "Based on that schema, generate a Drizzle ORM migration file."
3. "Using React and TailwindCSS, create a login form UI component. It needs email and password fields and a 'Log in' button."
4. "Write logic that takes username and password and sends a POST request to /api/auth/login."
5. "On login success, store the token in localStorage and redirect to the dashboard."
6. "Write tests for login failure scenarios (wrong password, user not found)."

### ykdojo's real example: building a voice transcription system

ykdojo applied this principle to build his own voice transcription system. Instead of starting with "build a voice transcription app," he decomposed the work like this:

1. First executable: only implement downloading the model
2. Second executable: only implement recording audio
3. Third executable: only implement transcribing a pre-recorded audio file
4. Fourth step: add keyboard shortcut detection
5. Fifth step: insert transcribed text at the user's cursor position
6. Final step: integrate everything into a single UI

By completing and validating each step before moving on, he was able to build a complex system reliably.

### Visualization: two ways to go from A to B

```text
Direct path (high failure rate): A → B
Stepwise path (high success rate): A → A1 → A2 → A3 → B
```

Because you validate at each stage and only need to fix that stage if something breaks, debugging becomes much easier.

## 1.2. Plan Mode vs YOLO Mode: When to Think vs When to Execute (Ado Tip #18, #19)

Claude Code offers two working styles. Choosing the right mode for the situation is a key skill for maximizing productivity.

### Plan Mode

Press Shift+Tab twice to enter Plan Mode. In this mode, Claude:

* reads and analyzes the codebase
* understands the architecture
* explores dependencies
* writes an implementation plan step-by-step

But it won't edit anything until you approve it. This implements the philosophy: "Think twice, execute once."

**Ado's advice:**

> "I default to Plan Mode about 90% of the time. In the latest version, you can give feedback when rejecting a plan, which makes iteration faster."

When to use Plan Mode:

* complex work you're doing for the first time
* large refactors spanning multiple files
* work that requires architectural change
* work where mistakes are expensive to recover (e.g., database migrations)

### YOLO Mode

If you run with `claude --dangerously-skip-permissions`, Claude auto-approves all actions. The word "dangerously" is there for a reason.

When to use YOLO Mode:

* simple, unambiguous tasks (e.g., "add a comment to this function")
* experimental prototyping
* working in an isolated environment (e.g., inside a container)
* repetitive tasks that take time (e.g., processing many files)

Warning: do not use YOLO Mode directly on your host system. ykdojo compares it to "unprotected sex" and strongly recommends using it only inside a container.

## 1.3. Context: The Skill of Controlling AI Memory (ykdojo Tip #5, #8; Ado Tip #15)

The most important resource in AI collaboration is context. Claude Code has a large context window (up to 200,000 tokens), but it is not infinite.

**ykdojo's analogy: "AI context is like milk"**

> "The key is keeping it fresh and compressed. Like old milk spoils, old context degrades AI performance."

Context is like AI's working memory. When it fills up with system prompts, code files, chat history, etc., AI can suffer from context drift: it forgets earlier important instructions. One study found that mixing multiple topics in one conversation can degrade performance by up to 39%.

### Context strategy 1: single-purpose conversations (ykdojo #14)

In a single conversation (terminal session), focus on one clear goal. If you're implementing login and suddenly ask, "and also improve the dashboard UI," your context gets polluted. Instead, open a new terminal tab and start a separate conversation.

### Context strategy 2: proactive compression (ykdojo #8)

As conversations get long, ask for a HANDOFF.md file for the next agent, then start fresh with `/clear`.

**ykdojo's real prompt:**

```text
Put the rest of the plan in the system-prompt-extraction folder as HANDOFF.md. Explain what you have tried,
what worked, what didn't work, so that the next agent with fresh context is able to just load that file and nothing
else to get started on this task and finish it up.
```

Claude then generates a HANDOFF.md that includes content like:

```markdown
# System Prompt Slimming - Handoff Document

## Goal

Reduce Claude Code's system prompt by ~45% (currently at 11%, need ~34% more).

## Current Progress

### What's Been Done

- Removed verbose examples from tool descriptions
- Shortened permission explanations
- Consolidated redundant instructions

### What Worked

- Regex-based pattern matching for finding repetitive text
- Testing each change individually before committing

### What Didn't Work

- Removing safety warnings (caused unexpected behavior)
- Over-aggressive minification (broke JSON parsing)

## Next Steps

1. Target the MCP server descriptions (estimated 2k tokens)
2. Simplify the hooks documentation
3. Test thoroughly after each change
```

### Context strategy 3: X-ray vision with /context (Ado #15)

Use `/context` to see exactly what consumes the context window:

* system prompt size
* MCP server prompts
* memory files (CLAUDE.md)
* loaded skills and agents
* conversation history

With that information, you can disable unnecessary MCPs or unload unused skills.

### Context strategy 4: disable auto-compaction (ykdojo #8)

Claude Code auto-compacts when the context fills up. ykdojo prefers to disable auto-compaction via `/config` and manage it manually, because:

1. auto-compaction reserves 45k tokens, reducing usable context
2. manual control prevents loss of important info
3. the HANDOFF.md approach is clearer and more verifiable

## 1.4. Choosing the Right Level of Abstraction (ykdojo Tip #32)

ykdojo compares using Claude Code to "exploring a giant iceberg." Sometimes you want a high-level view (Vibe Coding), and sometimes you need to dive into details (Deep Dive).

### Vibe Coding level (high abstraction)

You focus on the overall structure and flow and don't sweat individual lines. This is suitable for:

* one-off projects or prototypes
* less critical parts of a codebase
* quick experiments

### Deep Dive level (low abstraction)

You carefully inspect files, functions, code lines, and even dependencies. This is needed for:

* production code
* security-critical components
* complex bug debugging
* performance optimization

**ykdojo's advice:**

> "Some people say Vibe Coding is bad, but sometimes it's totally fine. The key is choosing the right abstraction level for the situation. It's not binary."

Practical example when adding a new feature:

1. high abstraction: "Build me a user profile page" -> understand the overall structure
2. mid abstraction: "Show me the validation logic for the profile edit form" -> review a specific capability
3. low abstraction: "Explain why this regex fails email validation" -> deep debugging

## 1.5. Be Braver in the Unknown (ykdojo Tip #35)

ykdojo says that using Claude Code made him "braver in the unknown." This shows that AI collaboration can expand not only productivity but also confidence and learning capacity.

Real example 1: not a React expert, but...

ykdojo found an issue in frontend code while working at Daft. He wasn't a React expert, but by repeatedly exploring the problem with Claude Code, he eventually fixed it.

Real example 2: new to Rust, but...

He faced a complex problem mixing Python and Rust. Even though he'd never worked with Rust, he asked Claude Code questions, explored the codebase, tried multiple solutions, and found an elegant fix.

The iterative problem-solving process:

1. initial attempt: try Claude's proposed solution -> doesn't work
2. slow down: "Let's go slowly. Explain exactly what this line means"
3. change direction: explore a different approach when blocked
4. adjust depth: increase or decrease abstraction as needed
5. final resolution: discover an elegant solution

ykdojo's lesson:

"Even in unknown worlds, with Claude Code you can do far more than you think. The key is controlling speed, asking the right questions, and iterating."
