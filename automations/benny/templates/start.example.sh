#!/usr/bin/env bash
# Starts one benny role. Setup copies this to .claude/benny/start and fills in the first block.
#
# start triage              background session that wakes every $wake
# start reproduce
# start triage --once       one wake, then exit; for a scheduler
# start reproduce --once
set -euo pipefail

repo="{{REPO}}"
state="{{STATE_DIRECTORY}}"
wake=5m
triage_model=(--model opus --effort medium)
reproduce_model=(--model opus --effort medium)

usage() { sed -n '4,7s/^# //p' "$0" >&2; exit 2; }

role=${1:-}
mode=${2:-}
[[ $mode == "" || $mode == --once ]] || usage
case $role in
  triage) flags=("${triage_model[@]}") ;;
  reproduce) flags=("${reproduce_model[@]}" --worktree benny-reproduce) ;;
  *) usage ;;
esac

cd "$repo"
mkdir -p "$state"
name=benny-$role

# One session per role: a second one would share its worktree. Both forms show
# up here. A scheduler's wake just skips; anyone else is told it failed.
running=$(claude agents --json --all | NAME=$name REPO=$(pwd -P) bun --no-env-file --config=/dev/null -e '
  const { NAME, REPO } = process.env;
  const sessions = JSON.parse(await Bun.stdin.text());
  const mine = sessions.filter((s) => s.pid && s.name === NAME && (s.cwd + "/").startsWith(REPO + "/"));
  console.log(mine.map((s) => s.id ?? s.sessionId).join(" "));
')
if [[ -n $running ]]; then
  echo "$name is already running: $running" >&2
  [[ $mode == --once ]] && exit 0
  exit 1
fi

flags+=(
  --name "$name"
  --setting-sources project
  --settings "$repo/.claude/benny/$role.settings.json"
  --permission-mode dontAsk
)
prompt="Read $repo/.claude/automations/benny/templates/$role-automation-prompt.md and follow it for one wake. The configuration is $repo/.claude/benny/configuration.yaml."

if [[ $mode == --once ]]; then
  # 0 waits for delegated workers however long they take.
  export CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0
  exec claude -p "${flags[@]}" --permission-prompts none --output-format json "$prompt"
fi
exec claude --bg "${flags[@]}" "/loop $wake $prompt"
