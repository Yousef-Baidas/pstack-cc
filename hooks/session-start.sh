#!/bin/sh
# Keeps poteto-mode on for an operator who turned on the plugin's router option.
# Says nothing in a session pstack-run started (its kickoff names what to read)
# or one that runs as poteto-agent (its own text does).
[ "${CLAUDE_PLUGIN_OPTION_ROUTER:-}" = true ] || exit 0
[ -z "${PSTACK_ROLE:-}" ] || exit 0

# A quote inside a JSON string is escaped, so this only matches the real field.
case $(tr -d ' \t\r\n') in
*'"agent_type":"pstack-cc:poteto-agent"'*) exit 0 ;;
esac

mode=$(cd "${0%/*}/../skills/poteto-mode" 2>/dev/null && pwd)/SKILL.md
if [ ! -f "$mode" ]; then
	echo "pstack-cc: poteto-mode's SKILL.md is missing, so the router is off" >&2
	exit 1
fi
cat <<EOF
The operator keeps poteto-mode on in every session. Before the first task, read $mode in full and work that way: it routes each task to its playbook and skills. After a compaction, read it again. A question that needs no work needs no playbook.
EOF
