---
title: "Git rebase: moving a branch onto a new base"
description: "How to bring changes from main into a feature branch by rewriting its history, and why conflicts and harder debugging call for care."
createdAt: 2023-02-17T17:17:02.867Z
updatedAt: 2026-12-30T18:52:29.687Z
tags: ["git"]
---

Git rebase is a powerful tool that allows developers to move a branch to a new base commit, effectively rewriting the branch history. This can be useful for cleaning up messy histories or incorporating changes from multiple branches. However, rebasing can also create conflicts and make it difficult to track down bugs. It's important to use rebasing carefully and with caution.

## How to Perform a Git Rebase

To perform a rebase, you must first ensure that you are on the branch that you want to rebase. Then, use the following command:

```sh
git rebase <new-base>
```

Where `<new-base>` is the commit you want to set as the new base for the branch. This will move the branch to the new base commit and re-write the branch history.

## Rebase Example

Let's say that you are working on a feature branch that was branched off from the main branch. While you were working on the feature, several changes were made to the main branch. Now, you want to incorporate those changes into your feature branch.

To do this, you can use Git rebase. First, switch to the feature branch:

```sh
git checkout feature-branch
```

Then, perform the rebase:

```sh
git rebase main
```

This will move the feature branch to the head of the main branch and re-write the branch history. Any changes you made on the feature branch will be applied on top of the changes in the main branch.

```mermaid
graph BT

M1[Main: A - B]
F1[Feature: C - D]
M2[Main: A - B - E]
F2[Feature: A - B - E - C' - D']

Rebase["Run rebase"]

M1-->|git checkout feature-branch|F1
F1-->|git rebase main|Rebase
Rebase-->F2
M1-->|Add new commit E| M2
M2-->|git checkout feature-branch|F2

style M1 fill:#f9d0c4
style F1 fill:#f9d0c4
style M2 fill:#f9d0c4
style F2 fill:#f9d0c4
style Rebase fill:#82c91e
```

If the rebase is successful, you can merge the feature branch back into the main branch. However, if there are conflicts during the rebase, you will need to resolve them before merging.

> - Rebase can be a powerful tool, but it can also be risky. It rewrites the branch history and can create conflicts and make it difficult to track down bugs.
> - Rebasing shared branches can cause confusion and create issues for other team members.
> - Rebasing should be used with caution, and it's a good practice to communicate with other team members before rebasing shared branches.

![Git Rebase: Rebase Example](/files/git-logo.png)
