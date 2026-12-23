#!/usr/bin/env bash
# Gives a build machine's empty home folder a small library, so a started app has something to show.
set -euo pipefail
[ -n "${CI:-}" ] || { echo "This writes to your home folder, so it only runs on a build machine." >&2; exit 1; }
hub="$HOME/.allskills"
mkdir -p "$hub"
entries=()
for name in api-design code-review debugging; do
  mkdir -p "$hub/$name"
  printf -- '---\nname: %s\ndescription: A sample skill for testing the installed app.\n---\n# %s\n' "$name" "$name" > "$hub/$name/SKILL.md"
  entries+=("\"$name\":{\"type\":\"directory\",\"path\":\"$name/\",\"links\":{}}")
done
(IFS=,; echo "{\"version\":1,\"skills\":{${entries[*]}}}") > "$hub/manifest.json"
