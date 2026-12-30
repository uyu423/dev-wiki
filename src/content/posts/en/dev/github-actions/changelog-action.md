---
title: "Automating Releases with requarks/changelog-action"
description: "Generate a changelog from Conventional Commits and publish a GitHub Release with requarks/changelog-action, with settings and a working example."
createdAt: 2026-02-13T05:05:22.477Z
updatedAt: 2026-02-13T05:05:22.477Z
tags: ["ci-cd","conventional-commits","release","changelog","automation","github-actions"]
---

> [!NOTE]
> Auto-generate changelogs from [Conventional Commits](https://www.conventionalcommits.org/) and create GitHub Releases using a single GitHub Action.

## Overview

[requarks/changelog-action](https://github.com/requarks/changelog-action) is a GitHub Action that analyzes commits between git tags and generates a Markdown changelog. It automatically handles PR links, author attribution, and BREAKING CHANGE highlights.

### Key Features

- Categorizes commits by Conventional Commit type
- Converts PR IDs into clickable links with author attribution
- Elevates `BREAKING CHANGE` notes to the top of version entries
- Exports changelog content as a workflow variable (for GitHub Release body)
- Optional CHANGELOG.md file generation/update
- Commit type filtering and gitmoji support

## Prerequisites

1. **Conventional Commits** format for commit messages
2. At least **two git tags** in the repository (previous tag + current tag)
3. Tag format: `v*` (e.g., `v0.2.3`)

### Conventional Commits Format

```text
type(scope): description

[optional body]

[optional footer(s)]
```

| Type | Description |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `refactor` | Code refactoring (no behavior change) |
| `docs` | Documentation changes |
| `test` | Adding/modifying tests |
| `chore` | Build, config, and other maintenance |
| `ci` | CI/CD configuration changes |
| `perf` | Performance improvements |
| `build` | Build system changes |
| `style` | Code formatting changes |

## Input Parameters

| Parameter | Required | Default | Description |
|-----------|----------|---------|-------------|
| `token` | Yes | — | GitHub API token (`${{ github.token }}`) |
| `tag` | Yes* | — | Current tag (single-tag mode) |
| `fromTag` | Yes* | — | Start tag for range-based changelog |
| `toTag` | Yes* | — | End tag for range-based changelog |
| `excludeTypes` | No | `build,docs,other,style` | Comma-separated commit types to exclude |
| `excludeScopes` | No | — | Comma-separated scopes to exclude |
| `restrictToTypes` | No | — | Include only specific types (overrides excludeTypes) |
| `writeToFile` | No | `true` | Auto-generate CHANGELOG.md |
| `changelogFilePath` | No | `CHANGELOG.md` | Changelog file path |
| `includeInvalidCommits` | No | `false` | Include non-conventional commits |
| `useGitmojis` | No | `true` | Prepend emoji to type headers |
| `reverseOrder` | No | `false` | List commits newest-to-oldest |

> [!WARNING]
> Use either `tag` OR both `fromTag`/`toTag`. In single-tag mode, the previous tag is detected automatically.

### Output

| Output | Description |
|--------|-------------|
| `changes` | Generated changelog content (without version/date header) |

## Real-World Example

### npm Package + GitHub Release

Adding changelog generation to an [npm auto-publish workflow](/en/dev/npm/github-ci-publish).

```yaml
name: Publish to npm

on:
  push:
    tags:
      - 'v*'

jobs:
  ci:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20, 22]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node-version }}
          cache: npm
      - run: npm ci
      - run: npm run check
      - run: npm run build
      - run: npm test

  publish:
    needs: ci
    runs-on: ubuntu-latest
    permissions:
      contents: write      # Required for GitHub Release creation
      id-token: write       # npm Trusted Publishing
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0    # Full history needed for tag comparison

      - uses: actions/setup-node@v4
        with:
          node-version: 24
          registry-url: https://registry.npmjs.org
          cache: npm
      - run: npm ci
      - run: npm run build

      - name: Verify tag matches package.json version
        run: |
          PKG_VERSION="v$(node -p "require('./package.json').version")"
          GIT_TAG="${GITHUB_REF#refs/tags/}"
          if [ "$PKG_VERSION" != "$GIT_TAG" ]; then
            echo "::error::Tag $GIT_TAG does not match package.json version $PKG_VERSION"
            exit 1
          fi

      - name: Generate changelog
        id: changelog
        uses: requarks/changelog-action@v1
        with:
          token: ${{ github.token }}
          tag: ${{ github.ref_name }}
          writeToFile: false
          excludeTypes: build,docs,other,style,ci,test,chore

      - name: Create GitHub Release
        uses: ncipollo/release-action@v1
        with:
          allowUpdates: true
          body: ${{ steps.changelog.outputs.changes }}
          tag: ${{ github.ref_name }}

      - run: npm publish --provenance --access public
```

### Key Configuration Points

#### 1. `fetch-depth: 0`

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0    # Default is 1 — change to full history
```

> [!CAUTION]
> Without `fetch-depth: 0`, the action cannot find the previous tag and will fail. This is mandatory.

#### 2. `contents: write` Permission

```yaml
permissions:
  contents: write     # Changed from read to write
```

`contents: write` is required for creating GitHub Releases. The same permission is needed if you commit CHANGELOG.md back to the repository.

#### 3. Customizing `excludeTypes`

```yaml
# User-facing changes only (feat, fix, refactor)
excludeTypes: build,docs,other,style,ci,test,chore

# Include all commit types
excludeTypes: ''

# Use default (excludes build, docs, other, style)
# Omit excludeTypes entirely
```

Choose based on project size and purpose. Small projects may benefit from including all types, while user-facing release notes are cleaner with only `feat`, `fix`, and `refactor`.

### Also Maintaining a CHANGELOG.md File

If you want to keep a CHANGELOG.md file in the repository alongside GitHub Releases:

```yaml
- name: Generate changelog
  id: changelog
  uses: requarks/changelog-action@v1
  with:
    token: ${{ github.token }}
    tag: ${{ github.ref_name }}
    writeToFile: true                  # Auto-generate CHANGELOG.md
    excludeTypes: build,docs,other,style,ci,test,chore

- name: Commit CHANGELOG.md
  uses: stefanzweifel/git-auto-commit-action@v5
  with:
    commit_message: 'docs: update CHANGELOG.md for ${{ github.ref_name }}'
    file_pattern: CHANGELOG.md
    branch: develop
```

> [!NOTE]
> With `writeToFile: true`, new version entries are appended to CHANGELOG.md. Duplicate entries for the same version are automatically prevented.

## Generated Changelog Format

Example output from changelog-action:

```markdown
### ✨ Features
- [`a1b2c3d`](https://github.com/owner/repo/commit/a1b2c3d) - Add client-side fallback for PAGES mode *(by @username)*

### 🐛 Bug Fixes
- [`d4e5f6g`](https://github.com/owner/repo/commit/d4e5f6g) - Fix query builder compatibility issue *(by @username)*

### ♻️ Refactoring
- [`h7i8j9k`](https://github.com/owner/repo/commit/h7i8j9k) - Extract fetchTree helper function *(by @username)*
```

## Caveats

- **Minimum 2 tags required** — The first release will fail if there is no previous tag. Create an initial tag (e.g., `v0.0.0`) beforehand.
- **Non-standard commit types** (e.g., `release:`) — Can be included with `includeInvalidCommits: true`, but using standard Conventional Commit types (e.g., `chore(release):`) is recommended.
- **Monorepo support** — Use scope filtering (`excludeScopes`) to generate separate changelogs per package.

## Related

- [Automated npm Package Publishing with GitHub Actions](/en/dev/npm/github-ci-publish)
- [requarks/changelog-action (GitHub)](https://github.com/requarks/changelog-action)
- [Conventional Commits Specification](https://www.conventionalcommits.org/en/)
- [ncipollo/release-action (GitHub)](https://github.com/ncipollo/release-action)
