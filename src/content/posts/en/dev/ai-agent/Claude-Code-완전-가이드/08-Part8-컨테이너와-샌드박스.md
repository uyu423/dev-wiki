---
title: "Claude Code Guide 08: Containers and sandboxes"
description: "Keep risky work such as --dangerously-skip-permissions inside a container, set boundaries with /sandbox and drive a worker Claude."
createdAt: 2026-02-17T10:18:43.350Z
updatedAt: 2026-02-17T10:18:44.487Z
tags: ["claude-code","docker","sandbox"]
series: { id: "claude-code-guide", order: 8 }
---

This chapter covers how to build isolated environments for safe experimentation and risky operations.

## 8.1. Isolate risky work with containers (ykdojo Tip #21)

The `--dangerously-skip-permissions` flag is convenient but risky. ykdojo compares it to "unprotected sex" and strongly recommends using a safety mechanism: containers.

Docker container setup:

```dockerfile
FROM ubuntu:22.04

# install basics
RUN apt-get update && apt-get install -y \
    curl git tmux vim \
    nodejs npm python3 python3-pip

# install Claude Code
RUN curl -fsSL https://claude.ai/install.sh | sh

# install Gemini CLI (optional)
RUN npm install -g @google/generative-ai-cli

# workspace
WORKDIR /workspace

CMD ["/bin/bash"]
```

Run the container:

```bash
# build image
docker build -t claude-sandbox .

# run container (mount host directory)
docker run -it --rm \
  -v $(pwd):/workspace \
  -e ANTHROPIC_API_KEY=$ANTHROPIC_API_KEY \
  claude-sandbox

# inside the container
claude --dangerously-skip-permissions
```

### Advanced: orchestrating worker Claude

A workflow where your local main Claude uses tmux to direct a "worker" Claude inside the container and collect results:

```text
# main Claude:
# 1. starts container via docker run
# 2. creates a tmux session
# 3. runs worker Claude
# 4. sends prompts via tmux send-keys
# 5. reads output via tmux capture-pane
# 6. returns results to the main session
```

ykdojo's real example:

Whenever a new Claude Code version is released, ykdojo delegates updating system prompt patches to a containerized worker Claude. The worker Claude:

1. analyzes new minified JavaScript
2. finds variable mappings
3. creates patch files
4. tests patch application
5. fixes failing patches
6. updates documentation

The whole process runs autonomously and the main Claude only reviews final results.

## 8.2. Sandbox mode and permission management (Ado Tip #20)

With `/sandbox`, you define a boundary once and let Claude work freely within it.

Example sandbox setup:

> /sandbox

```text
# Claude asks:
"Which commands should be auto-approved?"

> "Auto-approve npm install, npm test, git status, git diff"

# These commands now run automatically
```

Wildcard support:

```text
> "Auto-approve all MCP tools matching mcp__server__*"
```

Ado's advice:

"Sandbox gives both speed and security. Use Sandbox for trusted work, and containers for experimental work."

## 8.3. YOLO Mode: when you accept risk (Ado Tip #20)

```bash
claude --dangerously-skip-permissions
```

This flag automatically answers "yes" to every permission request.

When to use YOLO Mode:

* experimenting inside a container
* long autonomous tasks (e.g., Reddit research)
* trusted repetitive work

When NOT to use YOLO Mode:

* directly on the host system
* in directories with important data
* in production environments
