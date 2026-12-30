---
title: "Superpowers vs Oh My ClaudeCode (OMC) — Claude Code Plugin Comparison Report"
description: "Comparison report between Claude Code plugins Superpowers and Oh My ClaudeCode (OMC): philosophy, strengths/risks, and scenario-based selection."
createdAt: 2026-02-13T06:44:45.230Z
updatedAt: 2026-02-26T13:05:30.139Z
tags: []
---

> [!NOTE]
> This document compares two Claude Code plugins, [Superpowers*github.com/obra/superpowers*](https://github.com/obra/superpowers) and [Oh My ClaudeCode (OMC)*github.com/Yeachan-Heo/oh-my-claudecode*](https://github.com/Yeachan-Heo/oh-my-claudecode), focusing on philosophy, direction, strengths/risks, and when each is a better fit.
>
> Both projects evolve quickly. This page reflects publicly available information as of 2026-02-19, and you should re-check the "Freshness Checklist" before adopting.
>
> Note: This is a public-source comparison. It does not include any internal details from specific organizations, repositories, or codebases.

## 1. One-line takeaway

- **Superpowers**: A workflow / skills framework that *prevents agents from jumping straight into coding* by enforcing a development methodology (design -> plan -> TDD -> review -> branch finish)
- **OMC**: An orchestration layer that turns your agent into *many agents* via parallel execution, role separation, verification loops, and observability (HUD, cost, state)

Both are powerful, but they optimize different things:

- If your #1 goal is **discipline / verification / avoiding overbuilding**, Superpowers is a better default.
- If your #1 goal is **throughput / parallelization / operational automation**, OMC tends to fit better.

## 2. Project snapshot

| | Superpowers | Oh My ClaudeCode (OMC) |
|---|---|---|
| GitHub | https://github.com/obra/superpowers | https://github.com/Yeachan-Heo/oh-my-claudecode |
| What it is | agentic skills framework + software development workflow | multi-agent orchestration for Claude Code |
| Core message | "process over guessing" / TDD / evidence | "Don't learn Claude Code. Just use OMC." / Team-first |
| Main mechanism | skills (workflow enforcement) + worktree + TDD + code review | modes (autopilot/team/ralph/ulw/eco...) + routing + hooks/HUD + verify/fix loops |
| Install (Claude Code) | `/plugin marketplace add obra/superpowers-marketplace` then `/plugin install ...` | `/plugin marketplace add https://github.com/Yeachan-Heo/oh-my-claudecode` then `/plugin install oh-my-claudecode` |

## 3. Philosophy & direction

### 3.1. Superpowers: "enforce the methodology"

Superpowers is built to stop coding agents from immediately writing code and instead enforce a **design -> plan -> implement -> verify** workflow.

- Extract design intent through questions, then present design in readable chunks and require user approval.
- After approval, generate an implementation plan broken into 2-5 minute tasks; each task includes exact file paths and verification steps.
- Emphasize **true RED/GREEN TDD** (tests first).
- Include code review and branch finishing steps (merge/PR/cleanup) in the workflow.

Sources:
- README sections "The Basic Workflow" and "Philosophy": https://github.com/obra/superpowers
- RELEASE-NOTES: HARD-GATE, EnterPlanMode intercept, etc.: https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md

### 3.2. OMC: "maximize throughput via orchestration"

OMC routes work to specialized agents and can run tasks in parallel. It also has strong "operation" features (hooks, state, HUD, cost tracking).

- Team mode: a staged pipeline (`team-plan -> team-prd -> team-exec -> team-verify -> team-fix(loop)`) and is the recommended canonical surface.
- Multiple execution modes: autopilot/ultrawork/ralph/ecomode, etc.
- Rich operational surface: HUD/statusline, state files, hooks system, analytics.
- Optional multi-AI integration (Codex/Gemini via CLI/MCP) for cross-checking and design review.

Sources:
- README: https://github.com/Yeachan-Heo/oh-my-claudecode
- Architecture: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/ARCHITECTURE.md
- Reference: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md
- Docs website: https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html

## 4. What is enforced vs what is automated

| Dimension | Superpowers | OMC |
|---|---|---|
| Design phase gate | Strong (increasingly "no implementation before approval") | Often optional / guided (plan/PRD pipelines + routing) |
| TDD enforcement | Strong (RED/GREEN/REFACTOR as a core workflow) | Possible, but core focus is orchestration + verification |
| Parallelization | Available (skills exist for dispatching parallel agents) | Very strong (ultrawork/Team/ultrapilot) |
| Observability | Relatively simple (workflow-centered) | Rich (HUD/state/cost/hooks/analytics) |
| "Finish the job" bias | via process compliance | explicit modes like ralph + verify/fix loops |

## 5. Strengths & risks (practical)

### 5.1. Superpowers

Strengths
- Process-level guardrails against common agent failures (skip design, overbuild, skip tests)
- A "complete development loop" including git worktrees, reviews, and branch finishing

Risks / trade-offs
- Can feel heavy for small changes (design/plan gates add overhead)
- Cultural friction if your team is not aligned with TDD / process-first workflows
- There is an ongoing discussion about native integration with Claude Code **Agent Teams** (TeamCreate/TaskList/SendMessage)
  - https://github.com/obra/superpowers/issues/469
- A known issue reports that Superpowers' key injected context (e.g., expanded using-superpowers content) may **not propagate into subagent sessions**
  - https://github.com/obra/superpowers/issues/237
- Windows has recurring hook / path substitution issues that can freeze the CLI (platform/upstream dependency)
  - https://github.com/obra/superpowers/issues/419
  - https://github.com/obra/superpowers/issues/420
  - https://github.com/anthropics/claude-code/issues/23279
- The sequential subagent pattern can cause frequent permission prompts, interrupting long autonomous runs
  - https://github.com/obra/superpowers/issues/150

### 5.2. OMC

Strengths
- Strong throughput for large refactors / cross-cutting work via specialization + parallelism + verification loops
- Strong operational tooling (HUD/state/cost/hook system)

Risks / trade-offs
- Team mode relies on Claude Code native Teams and an experimental env flag (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`).
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md
- The recommended update flow includes re-running setup after updates; you need an operations routine to avoid unintended config overrides.
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md
  - https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html
- Release velocity is high and breaking changes do occur; pinning versions / staged rollouts help.
  - https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0
- Optional multi-model integration (Codex/Gemini) is powerful, but adds cost/policy/setup considerations.
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/README.md

### 5.3. "Reality risk" checklist (tooling pitfalls)

> [!WARNING]
> These are common failure points regardless of your codebase.

- **OS/shell compatibility**: are hooks `.sh`-based? how does it behave on Windows/PowerShell?
- **Multi-agent surface**: native Agent Teams vs sequential subagent dispatch
- **Context propagation**: do subagents inherit the same rules/discipline as the main session?
- **Update routine**: do you need to re-run setup after updates? any risk of config overwrite?
- **Default verification**: is TDD/review enforced by default or optional?

## 6. Scenario-based selection guide

| Scenario | Better default | Why |
|---|---|---|
| Agents often skip design or overbuild | Superpowers | hard workflow gates / checklists |
| High-risk code where tests matter (auth/payments/security) | Superpowers | TDD + evidence-first philosophy |
| Many large tasks touching multiple modules/layers | OMC | specialization + strong parallel execution |
| You want observability & cost-aware operations | OMC | HUD/analytics/state/hooks |
| You want to run an "agent organization" as a team | OMC | Team pipeline is first-class |

## 7. Adoption / operation tips

### 7.1. Running both at the same time

Both plugins inject strong session context and trigger automation. Running both at once can cause rule/routing collisions.

Recommended approach
- Apply one plugin per project (project-scoped configs are safer than global configs).
  - https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md

### 7.2. 2-hour pilot checklist

- Small feature (2-3 files)
  - Superpowers: do the design/plan gates feel productive or too heavy?
  - OMC: does the automatic delegation/parallelism feel like overhead?
- Medium refactor (10+ files)
  - Superpowers: are task breakdown + review loops effective?
  - OMC: does parallel execution + verify/fix loops deliver real speed/quality gains?

### 7.3. Minimizing operational risk

- **Version pinning**: for fast-moving projects, pilot -> pin -> gradual update is safer.
- **Config scope isolation**: prefer project-scoped configuration to limit blast radius.
- **Teams dependency check**: if you plan to use TeamCreate-based workflows, validate flags/permissions/OS early.

## 8. Freshness checklist (before adoption)

- Superpowers
  - README: https://github.com/obra/superpowers
  - RELEASE-NOTES: https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md
  - Key issues that affect the decision:
    - subagent context propagation: https://github.com/obra/superpowers/issues/237
    - Agent Teams integration discussion: https://github.com/obra/superpowers/issues/469
    - Windows hooks: https://github.com/obra/superpowers/issues/419
- OMC
  - README: https://github.com/Yeachan-Heo/oh-my-claudecode
  - CHANGELOG: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/CHANGELOG.md
  - REFERENCE: https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md
  - Breaking changes (e.g., v4.0.0): https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0

## References

- [Superpowers](https://github.com/obra/superpowers): github.com/obra/superpowers
- [Superpowers Release Notes](https://raw.githubusercontent.com/obra/superpowers/main/RELEASE-NOTES.md): raw.githubusercontent.com
- [Superpowers: How I'm using coding agents in Oct 2025](https://blog.fsck.com/2025/10/09/superpowers/): blog.fsck.com
- [Superpowers issue #237 — subagent context gap](https://github.com/obra/superpowers/issues/237): github.com
- [Superpowers issue #469 — Agent Teams integration discussion](https://github.com/obra/superpowers/issues/469): github.com
- [Superpowers issue #419 — Windows SessionStart freeze](https://github.com/obra/superpowers/issues/419): github.com
- [Superpowers issue #150 — subagent permission prompts](https://github.com/obra/superpowers/issues/150): github.com
- [Oh My ClaudeCode](https://github.com/Yeachan-Heo/oh-my-claudecode): github.com/Yeachan-Heo/oh-my-claudecode
- [OMC Documentation](https://yeachan-heo.github.io/oh-my-claudecode-website/docs.html): yeachan-heo.github.io
- [OMC Architecture](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/ARCHITECTURE.md): raw.githubusercontent.com
- [OMC Reference](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/docs/REFERENCE.md): raw.githubusercontent.com
- [OMC Changelog](https://raw.githubusercontent.com/Yeachan-Heo/oh-my-claudecode/main/CHANGELOG.md): raw.githubusercontent.com
- [OMC v4.0.0 Release Notes (Breaking Changes)](https://github.com/Yeachan-Heo/oh-my-claudecode/releases/tag/v4.0.0): github.com

## Related Pages

- [Claude Code Native Team vs OMC Team/Swarm — Deep Architecture Comparison](/ko/dev/ai-agent/claude-code-native-team-vs-omc-team): dev/ai-agent/claude-code-native-team-vs-omc-team
- [Oh My ClaudeCode (OMC) Reference](/ko/dev/ai-agent/oh-my-claudecode-reference): dev/ai-agent/oh-my-claudecode-reference
- [Oh My ClaudeCode (OMC) — Online Tips & Case Studies](/ko/dev/ai-agent/oh-my-claudecode-online-tips): dev/ai-agent/oh-my-claudecode-online-tips
- [Claude Code Setup (Personal)](/ko/dev/ai-agent/claude-code-setup-for-yowu): dev/ai-agent/claude-code-setup-for-yowu
- [Context / Token Management for Claude Code](/ko/dev/ai-agent/context-token-management): dev/ai-agent/context-token-management
- [Oh My OpenCode vs Oh My ClaudeCode — Comprehensive Comparison](/en/dev/ai-agent/omo-vs-omc): dev/ai-agent/omo-vs-omc
- [Part 06: Advanced Features - MCP, Hooks, Agents](/ko/dev/ai-agent/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents): notes/Claude-Code-완전-가이드/06-Part6-고급기능-MCP-Hooks-Agents
- [Part 05: Git & GitHub Workflow Mastery](/ko/dev/ai-agent/Claude-Code-완전-가이드/05-Part5-Git과-GitHub-워크플로우-완전정복): notes/Claude-Code-완전-가이드/05-Part5-Git과-GitHub-워크플로우-완전정복
