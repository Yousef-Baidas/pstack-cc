#!/usr/bin/env bash
# run.sh <folder-name> <prompt>: one headless session in that folder
set -uo pipefail
r=/tmp/p5/report-a/runs; n=$1
cd "/tmp/p5/w/$n/pantry" || exit 1
for v in $(env | grep -oE '^(CLAUDE[A-Z_]*|AI_AGENT)' | grep -vE 'OAUTH|CONFIG_DIR'); do unset "$v"; done
s="{\"hooks\":{\"InstructionsLoaded\":[{\"hooks\":[{\"type\":\"command\",\"command\":\"cat >> /tmp/log/loaded.jsonl; echo >> /tmp/log/loaded.jsonl\"}]}]}}"
mkdir -p "$r/$n.log"
timeout 900 bwrap --dev-bind / / --tmpfs /tmp --bind "/tmp/p5/w/$n" "/tmp/p5/w/$n" --bind "$r/$n.log" /tmp/log --chdir "/tmp/p5/w/$n/pantry" \
  claude -p "$(cat "/tmp/p5/report-a/prompts/$2.txt")" \
  --model opus --effort medium --setting-sources project --strict-mcp-config --settings "$s" \
  --permission-mode acceptEdits --allowedTools "Bash(bun *)" "Bash(git diff *)" "Bash(git status *)" "Bash(git log *)" "Bash(ls *)" "Bash(cat *)" "Bash(PANTRY_FILE=* bun *)" "Bash(mktemp *)" \
  --no-session-persistence --max-budget-usd 2 --output-format stream-json --verbose --debug-file /tmp/log/debug.txt \
  > "$r/$n.jsonl" 2> "$r/$n.stderr" < /dev/null
echo "$n exit $?"
