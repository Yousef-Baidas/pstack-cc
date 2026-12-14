#!/bin/sh
# Costs one file test in a session with no done check. "pstack-run done-check set"
# arms one. Anything broken lets the session stop, with a message.
id=${CLAUDE_CODE_SESSION_ID:-}
case $id in
'' | *[!A-Za-z0-9-]*) exit 0 ;;
esac
[ -f "${XDG_STATE_HOME:-${HOME:-}/.local/state}/pstack-cc/done-check/$id.json" ] || exit 0

let_go() {
	printf '{"systemMessage":"pstack-cc: %s, so the done check did not run and this stop went through."}\n' "$1"
	exit 0
}
command -v bun >/dev/null 2>&1 || let_go "bun is not on PATH"
out=$("${0%/*}/../scripts/pstack-run" stop-hook) || let_go "pstack-run failed"
[ -z "$out" ] || printf '%s\n' "$out"
