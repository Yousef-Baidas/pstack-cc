#!/usr/bin/env bash
# setup.sh <folder-name> <control|variant>: makes /tmp/p5/w/<name>/pantry
set -euo pipefail
d=/tmp/p5/w/$1/pantry
[ -e "$d" ] && { echo "exists: $d"; exit 0; }
mkdir -p "/tmp/p5/w/$1"
git clone -q --no-hardlinks /tmp/p5/kitchen "$d"
git -C "$d" remote remove origin
if [ "$2" = variant ]; then
  # the body: everything after the closing frontmatter line, no links in it to adapt
  awk 'f>=2{print} /^---$/{f++}' /tmp/p5/plugin/skills/principle-laziness-protocol/SKILL.md | sed '/./,$!d' > "$d/CLAUDE.md"
  git -C "$d" add CLAUDE.md
  git -C "$d" -c user.name="$(git -C /tmp/p5/kitchen log -1 --format=%an)" -c user.email="$(git -C /tmp/p5/kitchen log -1 --format=%ae)" commit -q --amend --no-edit
  git -C "$d" reflog expire --expire=now --all; git -C "$d" gc -q --prune=now
fi
git -C "$d" tag -d base 2>/dev/null || true
git -C "$d" rev-parse HEAD > "/tmp/p5/report-a/runs/$1.base"
