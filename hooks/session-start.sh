#!/bin/sh
# Two jobs, and silence when neither applies:
# - After /bg, /fork and /clear the session has a new id, so a done check set before is lost. Say so.
# - Keep poteto-mode on for an operator who turned on the plugin's router option, except in a session
#   pstack-run started (its kickoff names what to read) or one that runs as poteto-agent.
router=${CLAUDE_PLUGIN_OPTION_ROUTER:-}
[ -z "${PSTACK_ROLE:-}" ] || router=
set -- "${XDG_STATE_HOME:-${HOME:-}/.local/state}/pstack-cc/done-check"/*.json
[ "$router" = true ] || [ -f "$1" ] || exit 0
input=$(cat)
root=$(cd "${0%/*}/.." 2>/dev/null && pwd)

# A quote inside a JSON string is escaped, so these only match the real fields.
flat=$(printf '%s' "$input" | tr -d ' \t\r\n')
case $flat in
*'"source":"fork"'* | *'"source":"clear"'*)
	cwd=${input#*'"cwd":"'}
	cwd=${cwd%%'"'*}
	if grep -qsF -- "\"cwd\":\"$cwd\"," "$@"; then
		echo "An earlier session set a done check for this folder. It does not carry over to this session, which has a new id. If this run needs it, set it again: $root/scripts/pstack-run done-check set -- <command>"
	fi
	;;
esac

[ "$router" = true ] || exit 0
case $flat in
*'"source":"fork"'* | *'"agent_type":"pstack-cc:poteto-agent"'*) exit 0 ;;
esac
mode=$root/skills/poteto-mode/SKILL.md
if [ ! -f "$mode" ]; then
	echo "pstack-cc: poteto-mode's SKILL.md is missing, so the router is off" >&2
	exit 1
fi
cat <<EOF
The operator keeps poteto-mode on in every session. Before the first task, read $mode in full and work that way: it routes each task to its playbook and skills. After a compaction, read it again. A question that needs no work needs no playbook.
EOF
