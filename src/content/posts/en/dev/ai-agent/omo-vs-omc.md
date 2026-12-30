---
title: "Oh My OpenCode vs Oh My ClaudeCode — Comprehensive Comparison"
description: "English version of the Korean page comparing Oh My OpenCode (OMO) and Oh My ClaudeCode (OMC): philosophy, agent systems, modes, and scenario-based guidance."
createdAt: 2026-02-13T06:44:45.240Z
updatedAt: 2026-02-17T10:14:12.359Z
tags: ["ai-agent","oh-my-claudecode","sisyphus","multi-agent","orchestration","llm","claude-code","oh-my-opencode","opencode"]
---

> [!NOTE]
> A comparison of two AI coding agent orchestration plugins: Oh My OpenCode (OMO) and Oh My ClaudeCode (OMC). Covers philosophy, architecture, features, and when each is a better fit. Information as of 2026-02-13.

> [!TIP]
> Korean original: [Oh My OpenCode vs Oh My ClaudeCode — 종합 비교 분석*dev/ai-agent/omo-vs-omc*](/ko/dev/ai-agent/omo-vs-omc)

## Project overview

| | **Oh My OpenCode (OMO)** | **Oh My ClaudeCode (OMC)** |
|---|---|---|
| Author | [code-yeongyu](https://github.com/code-yeongyu) | [Yeachan-Heo](https://github.com/Yeachan-Heo) |
| GitHub stars (approx.) | 30.9k | 6.0k |
| Latest release (at time of writing) | v3.5.3 (2026-02-12) | v4.2.6 (2026-02-13) |
| Base platform | [OpenCode](https://github.com/sst/opencode) (Go, SST) | [Claude Code](https://docs.anthropic.com/claude-code) (Anthropic official CLI) |
| License | SUL-1.0 (custom) | MIT |
| Slogan | "the best agent harness" | "Teams-first Multi-agent orchestration" |
| Relationship | Original | Inspired by OMO ("Inspired by oh-my-opencode") |
| GitHub | https://github.com/code-yeongyu/oh-my-opencode | https://github.com/Yeachan-Heo/oh-my-claudecode |

---

## Philosophy & direction

### OMO: "hacker/Linux spirit" (model sovereignty)

> [!TIP]
> *"If Claude Code is macOS, OpenCode is Linux. Oh My OpenCode is Ubuntu."*

The core philosophy is **model sovereignty**: avoid vendor lock-in; let users pick the best model/provider per agent.

- **Sisyphus**: LLMs roll their boulder every day; with the right tools and colleagues they can write senior-quality code.
- **Hephaestus**: a goal-driven autonomous executor; given an outcome, it finds a path and ships.
- **Approach**: keep the core agent roster small and extend via categories; heavy experimentation distilled into defaults.

### OMC: "zero learning curve + team orchestration"

> [!TIP]
> *"Don't learn Claude Code. Just use OMC."*

The core philosophy is **team-first, staged quality assurance**: specialized agents follow a real development pipeline and validate completion with evidence.

- **Team pipeline**: not a solo agent; like a CTO assembling the right specialists for each stage.
- **Approach**: 28 specialized agents inside Claude ecosystem; optionally uses external AI (Codex/Gemini) as cross-checking support.
- **Knowledge accumulation**: project memory/notepad for preserving conventions across sessions.

---

## Agent system comparison

### OMO: a small core roster + category system

A deliberately small set of "core" agents, plus categories that can map to different providers/models.

### OMC: 28 specialists organized as an "org chart"

OMC explicitly models lanes (build/analysis, review, domain specialists, product, coordination) and routes tasks accordingly.

### Key difference

> [!NOTE]
> **OMO**: fewer agents + maximum freedom to pick providers/models. "A mercenary squad where you choose the best weapon for each fight."\
> **OMC**: many role-specialized agents with dedicated prompts. "A structured organization with clear responsibilities."

---

## Model strategy

| | **OMO** | **OMC** |
|---|---|---|
| Model control | Pick provider/model/variant per agent | Tier-based routing (haiku/sonnet/opus) |
| External models | First-class (OpenAI/Gemini/Ollama, etc.) | Secondary via MCP (Codex CLI, Gemini CLI) |
| Local models | Yes (Ollama) | No |
| Provider stance | multi-provider by design | Claude-native + optional external cross-check |

Example (OMO-style) model mapping:

```json
{
  "agents": {
    "sisyphus": { "model": "anthropic/claude-opus-4-6", "variant": "max" },
    "hephaestus": { "model": "openai/gpt-5.3-codex", "variant": "medium" },
    "oracle": { "model": "openai/gpt-5.2", "variant": "high" }
  },
  "categories": {
    "visual-engineering": { "model": "google/gemini-3-pro" },
    "ultrabrain": { "model": "openai/gpt-5.3-codex", "variant": "xhigh" }
  }
}
```

> [!WARNING]
> This level of per-agent provider control is a core differentiator for OMO.

---

## Hooks system

| | **OMO v3.5.3** | **OMC v4.1.9** |
|---|---|---|
| Total hooks | 44 | 31 |

Shared core hooks include items like todo continuation, keyword detection, session recovery, and edit error recovery.

---

## Execution modes

| Mode | **OMO** | **OMC** | Primary use |
|---|---|---|---|
| Ultrawork (`ulw`) | Yes | Yes | maximum parallelism |
| Ralph | Yes | Yes | persistence via verify/fix loops |
| Team | No | Yes (recommended) | staged pipeline (plan->prd->exec->verify->fix) |
| Autopilot | No | Yes | single-lead autonomous execution |
| Ecomode | No | Yes | token/cost optimization |
| Pipeline | No | Yes | sequential chaining |
| Think mode (`ultrathink`) | Yes | No | extended reasoning |
| Hephaestus | Yes | No | goal-driven autonomous executor |

---

## Skills & MCP

| | **OMO** | **OMC** |
|---|---|---|
| Built-in skills | 5 | 37 |
| Built-in MCP | 3 | 3 (OMC tools + Codex CLI + Gemini CLI) |
| Skill portability | Claude Code skills can be loaded (compat layer) | native |

> [!NOTE]
> OMO's Claude Code compatibility layer can make "write once, reuse across both" workflows possible.

---

## Strengths & weaknesses

### OMO strengths

- True multi-model freedom (per-agent provider/model mapping)
- Large community and high iteration velocity
- Goal-driven autonomous execution via Hephaestus
- Local model support (Ollama)
- Dense recovery/stability hook coverage

### OMO weaknesses

- Fewer dedicated "review lane" specialists (code review, security, test strategy) compared to OMC
- No first-class staged team pipeline surface
- Weak(er) session-to-session project memory compared to OMC

### OMC strengths

- 28 highly specialized agents (including review and product lanes)
- Team pipeline for staged quality assurance
- Project memory + learned patterns
- Multiple execution modes including ecomode and pipeline
- Claude Code native integration

### OMC weaknesses

- Claude subscription dependency (Anthropic)
- External models are secondary via MCP
- No local model support
- Less freedom to map providers/models per agent

---

## Scenario-based decision table

| Scenario | Recommended | Why |
|---|---|---|
| Frontend UI/UX consistency | OMO | direct Gemini usage (1M context) |
| Fast bug fix & exploration | OMO | lightweight runtime + fast search agent |
| Logic-heavy / math-heavy tasks where Codex shines | OMO | can route to Codex variants directly |
| Writing/docs work | OMO | route writing to a best-fit model/category |
| Long autonomous execution | OMO | Hephaestus + persistence loops |
| Experimenting with many models/providers | OMO | designed for it |
| Local/offline workflows | OMO | Ollama |
| Large refactors with staged quality gates | OMC | Team pipeline |
| Code review / security review | OMC | dedicated specialist reviewers |
| Architecture design and plan critique | OMC | analyst->planner->critic lanes |
| Product thinking (PM/UX research) | OMC | product lane |
| Token budget savings | OMC | ecomode |

---

## Practical dual-operation strategy

### For daily coding: favor OMO

- quick changes, exploration, single-feature work
- areas where you want to pick the best model (UI, logic, writing)
- model experiments and local model usage

### For high-stakes projects: favor OMC

- large refactors, architecture changes
- formal review lanes (security/code quality)
- Team pipeline workflows
- long-lived projects that benefit from project memory

---

## Additional insights

### Same DNA, different evolution

Both projects share a "Sisyphus" vibe and similar hook naming patterns. OMC started with inspiration from OMO, but evolved in a different direction.

```text
OMO -> hacker / power-user direction (model freedom, terminal purity)
OMC -> team / enterprise direction (specialization, process, memory)
```

### Skill ecosystem synergy

Because OMO can load Claude Code skills via a compatibility layer, skills you write once may be usable in both ecosystems.

### One-line metaphor

> [!TIP]
> **OMO is a duelist who chooses the best weapon (model) per fight. OMC is a commander who runs a 28-person specialist organization.**

---

## References

- [Oh My OpenCode (OMO)](https://github.com/code-yeongyu/oh-my-opencode): github.com
- [Oh My ClaudeCode (OMC)](https://github.com/Yeachan-Heo/oh-my-claudecode): github.com
- [OpenCode](https://opencode.ai): opencode.ai
- [Claude Code](https://docs.anthropic.com/claude-code): docs.anthropic.com
- [OMC website](https://yeachan-heo.github.io/oh-my-claudecode-website): yeachan-heo.github.io

## Related Pages

- [Superpowers vs Oh My ClaudeCode (OMC) — Claude Code Plugin Comparison Report](/en/dev/ai-agent/superpowers-vs-omc): dev/ai-agent/superpowers-vs-omc
- [Oh My OpenCode vs Oh My ClaudeCode — 종합 비교 분석](/ko/dev/ai-agent/omo-vs-omc): dev/ai-agent/omo-vs-omc
