#!/bin/sh
# Costs two tests in an ordinary session. "pstack-run done-check set" arms a check
# for one session, and a session pstack-run started also notes that its turn ended.
# Anything broken lets the session stop, with a message.
id=${CLAUDE_CODE_SESSION_ID:-}
case $id in
'' | *[!A-Za-z0-9-]*) exit 0 ;;
esac
state=${XDG_STATE_HOME:-${HOME:-}/.local/state}/pstack-cc
check=$state/done-check/$id.json
[ -n "${PSTACK_ROLE:-}" ] || [ -f "$check" ] || exit 0
input=$(cat)

# claude agents can keep calling a session "working" after its last turn, so
# pstack-run also reads this: the input says whether anything will wake the session.
if [ -n "${PSTACK_ROLE:-}" ]; then
	(
		umask 077
		mkdir -p "$state/turns" &&
			printf '%s\n' "$input" >"$state/turns/$id.new" &&
			mv -f "$state/turns/$id.new" "$state/turns/$id.json"
	) 2>/dev/null
fi
[ -f "$check" ] || exit 0

let_go() {
	printf '{"systemMessage":"pstack-cc: %s, so the done check did not run and this stop went through."}\n' "$1"
	exit 0
}
command -v bun >/dev/null 2>&1 || let_go "bun is not on PATH"
out=$(printf '%s' "$input" | "${0%/*}/../scripts/pstack-run" stop-hook) || let_go "pstack-run failed"
[ -z "$out" ] || printf '%s\n' "$out"
