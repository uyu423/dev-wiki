---
title: "Advanced Techniques for Using Git Effectively"
description: "What rebase, interactive rebase, cherry-pick, stash and reflog are good for, when to be careful with them and which commands to run."
createdAt: 2023-02-17T17:13:28.377Z
updatedAt: 2023-02-17T17:27:42.621Z
tags: ["git"]
---

Git is a powerful version control system that allows developers to track changes in their codebase and collaborate with others. While many developers use Git regularly, there are advanced techniques that can help make using Git even more effective. In this blog post, we'll cover some of the most useful advanced Git techniques.

## 1. Rebasing

One of the most powerful and potentially dangerous techniques in Git is rebasing. Rebasing is the process of moving a branch to a new base commit, effectively re-writing the branch history. This can be useful for cleaning up messy histories or incorporating changes from multiple branches. However, rebasing can also create conflicts and make it difficult to track down bugs. It's important to use rebasing carefully and with caution.

To rebase a branch, use the following command:

```sh
git rebase <new-base>
```

- [Git Rebase](/en/dev/Git/git-rebase): wiki.yowu.dev

## 2. Interactive Rebase

Interactive rebase is a more advanced form of rebasing that allows you to selectively edit, delete, or reorder commits in a branch history. This can be useful for cleaning up commit messages, combining related commits, or removing unnecessary changes.

To start an interactive rebase, use the following command:

```sh
git rebase -i <new-base>
```

- [Git Interactive Rebase](/en/dev/Git/git-interactive-rebase): wiki.yowu.dev

## 3. Cherry-picking

Cherry-picking is a technique for applying individual commits from one branch to another. This can be useful when you want to incorporate a specific change from one branch into another without merging the entire branch.

To cherry-pick a commit, use the following command:

```sh
git cherry-pick <commit-hash>
```

- [Git Cherry-pick](/en/dev/Git/git-cherry-pick): wiki.yowu.dev

## 4. Stash

Stash is a feature in Git that allows you to temporarily save changes that are not ready to be committed. This can be useful when you need to switch to a different branch or work on a different feature without committing your current changes.

To stash changes, use the following command:

```sh
git stash save
```

To apply stashed changes, use the following command:

```sh
git stash apply
```

- [Git Stash](/en/dev/Git/git-stash): wiki.yowu.dev

## 5. Git Reflog

Git reflog is a powerful tool for recovering lost commits or branches. Reflog keeps track of the history of your Git repository, including all the changes you've made, even if you've deleted them. This can be useful for recovering lost commits or branches that were accidentally deleted.

To view reflog, use the following command:

```sh
git reflog
```

- [Git Reflog](/en/dev/Git/git-reflog): wiki.yowu.dev

![Advanced Techniques for Using Git Effectively: 5. Git Reflog](/files/git-logo.png)
