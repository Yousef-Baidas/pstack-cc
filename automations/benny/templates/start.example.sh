#!/usr/bin/env bash
# Starts one benny role. Setup copies this to .claude/benny/start and fills in the first block.
#
# start triage              background session that wakes every $wake
# start reproduce           refused while reproduce_runs_in is empty
# start triage --once       one wake, then exit; for a scheduler
# start reproduce --once
set -euo pipefail

repo="{{REPO}}"
state="{{STATE_DIRECTORY}}"
artifacts="{{ARTIFACT_DIRECTORY}}"
wake=5m
triage_model=(--model opus --effort medium)
reproduce_model=(--model opus --effort medium)
# Where the reproduce role runs. It runs code that a Slack report can set off,
# so it stays off until this script runs in one of these places. The operator
# fills this in. It is their word: nothing here can check it.
reproduce_runs_in=""  # off. container, vm or separate-user

usage() { sed -n '4,7s/^# //p' "$0" >&2; exit 2; }

role=${1:-}
mode=${2:-}
[[ $mode == "" || $mode == --once ]] || usage
case $role in
  triage) flags=("${triage_model[@]}") ;;
  reproduce) flags=("${reproduce_model[@]}" --worktree benny-reproduce) ;;
  *) usage ;;
esac

# Before anything is made or started.
if [[ $role == reproduce ]]; then
  case $reproduce_runs_in in
    container | vm | separate-user) ;;
    *)
      echo "reproduce is off: reproduce_runs_in in $0 is \"$reproduce_runs_in\", not container, vm or separate-user. Read \"before you turn on reproduce\" in $repo/.claude/automations/benny/README.md first." >&2
      exit 1
      ;;
  esac
fi

# This script and the slack-guard hook run on it, in both roles.
if ! command -v bun >/dev/null; then
  echo "benny needs bun, and there is none on this PATH: $PATH" >&2
  exit 1
fi

cd "$repo"
mkdir -p "$state"
name=benny-$role
settings=$repo/.claude/benny/$role.settings.json

# scripts/repo trusts what is in .git, so test runs must not write there. An
# install from before that rule has settings without it.
if [[ $role == reproduce ]] && ! SETTINGS=$settings GIT=$repo/.git bun --cwd=/ --no-env-file --config=/dev/null -e '
  const { SETTINGS, GIT } = process.env;
  const settings = await Bun.file(SETTINGS).json().catch(() => null);
  process.exit(settings?.sandbox?.filesystem?.denyWrite?.includes(GIT) ? 0 : 1);
'; then
  echo "$settings needs \"$repo/.git\" in sandbox.filesystem.denyWrite; compare it with templates/reproduce.settings.example.json" >&2
  exit 1
fi

# One session per role: a second one would share its worktree. A scheduler's
# wake just skips; anyone else is told it failed.
already() {
  echo "$name is already running: $1" >&2
  [[ $mode == --once ]] && exit 0
  exit 1
}

# Two starts at the same instant don't see each other's session yet, so first
# take a numbered lock. ln is atomic. A lock holds while the process that wrote
# it lives, which exec below turns into the session itself. A dead one is
# passed by taking the next number, never removed by a process that lost.
born() { LC_ALL=C TZ=UTC0 ps -o lstart= -p "$1" 2>/dev/null; }
alive() { [[ -n $1 && -n $2 && $(born "$1") == "$2" ]]; }
newest() { find "$state" -maxdepth 1 -name "$role.lock.*" | sed 's/.*\.//' | sort -n | tail -1; }
mine=$state/$role.starting.$$
now=$(born $$) || now=''
if [[ -z $now ]]; then
  echo "benny needs a ps that knows '-o lstart', such as the one in procps" >&2
  exit 1
fi
printf '%s %s\n' "$$" "$now" >"$mine"
last=$(newest)
pid=''
started=''
[[ -z $last ]] || read -r pid started <"$state/$role.lock.$last" || true
took=$((${last:-0} + 1))
if alive "$pid" "$started" || ! ln "$mine" "$state/$role.lock.$took" 2>/dev/null || [[ $(newest) != "$took" ]]; then
  rm -f "$mine"
  read -r pid started <"$state/$role.lock.$(newest)" || true
  already "process ${pid:-unknown}"
fi
rm -f "$mine"
for ((old = took - 1; old > 0; old--)); do
  [[ -e $state/$role.lock.$old ]] || break
  rm -f "$state/$role.lock.$old"
done

# Sessions that are already up, in either form.
running=$(claude agents --json --all | NAME=$name REPO=$(pwd -P) bun --cwd=/ --no-env-file --config=/dev/null -e '
  const { NAME, REPO } = process.env;
  const sessions = JSON.parse(await Bun.stdin.text());
  const mine = sessions.filter((s) => s.pid && s.name === NAME && (s.cwd + "/").startsWith(REPO + "/"));
  console.log(mine.map((s) => s.id ?? s.sessionId).join(" "));
')
[[ -z $running ]] || already "session $running"

# The sandbox can only open a folder that exists. In a shared place such as
# /tmp, someone else may have made it first.
if [[ $role == reproduce ]]; then
  mkdir -p "$(dirname "$artifacts")"
  mkdir -m 700 "$artifacts" 2>/dev/null || true
  if [[ -L $artifacts || ! -d $artifacts || ! -O $artifacts ]]; then
    echo "$artifacts is not a folder of yours; choose another control.artifact_directory" >&2
    exit 1
  fi
  chmod 700 "$artifacts"
fi

flags+=(
  --name "$name"
  --setting-sources project
  --settings "$settings"
  --permission-mode dontAsk
)
prompt="Read $repo/.claude/automations/benny/templates/$role-automation-prompt.md and follow it for one wake. The configuration is $repo/.claude/benny/configuration.yaml."

if [[ $mode == --once ]]; then
  # 0 waits for delegated workers however long they take.
  export CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0
  exec claude -p "${flags[@]}" --permission-prompts none --output-format json "$prompt"
fi
exec claude --bg "${flags[@]}" "/loop $wake $prompt"
