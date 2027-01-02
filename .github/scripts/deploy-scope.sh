#!/bin/bash
# Says whether a deployment needs an approval. Posts and their pictures may go out by themselves, all else may not.
# usage: deploy-scope.sh <last deployed commit, may be empty> <commit to deploy>
# This file is below .github/scripts and not in a workflow, so deploy.yml runs the copy of the last deployed commit.
set -euo pipefail
base=$1 head=$2
needs() { echo "$1" >&2; echo true; exit 0; }

[ -n "$base" ] || needs "nothing was deployed before"
git merge-base --is-ancestor "$base" "$head" || needs "$base is not an ancestor of $head"

list=$(mktemp)
git diff --raw --no-renames --no-abbrev -z "$base" "$head" >"$list"
while IFS= read -r -d '' entry && IFS= read -r -d '' path; do
  read -r _ mode _ <<<"$entry"
  # 100644 is a plain file, 000000 a removed one. A link could lead to any file of the build machine.
  [[ $mode = 100644 || $mode = 000000 ]] || needs "mode $mode: $path"
  [[ $path != *$'\n'* ]] || needs "line break in a file name"
  [[ $path =~ ^src/content/posts/[^/]+/.+\.md$ || $path =~ ^public/files/[^/]+\.(webp|png|jpg|jpeg|gif)$ || $path = src/data/image-sizes.json ]] || needs "not a post or picture: $path"
done <"$list"
echo "only posts and pictures changed since $base" >&2
echo false
