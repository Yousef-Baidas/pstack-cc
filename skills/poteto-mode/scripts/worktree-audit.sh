#!/usr/bin/env bash
# Read-only worktree prune audit. Classifies every git worktree by size, merge
# state, uncommitted work, remote/PR state, and the most recent chat that
# operated in it. Emits a table sorted by size with a suggested bucket. Never
# deletes anything; deletion stays a human-gated step in the playbook.
#
# BUCKET is "unknown, check by hand" when an input that decides it could not be
# read, when the worktree is locked, or when a rebase, merge, git am, cherry-pick,
# revert or bisect is in progress there. stderr says which. Needs git 2.36 or
# newer, jq, rg and gh.
#
# PR counts open PRs from any author, forks included, and closed ones only when
# they are yours.
#
# LAST_CHAT counts chats started in the main worktree, in the worktree itself, or
# in a subfolder of either. A chat started anywhere else is not seen. It may write
# the path in full or from the home folder, as ~/, $HOME/ or ${HOME}/, with any
# quoting. A path through a linked folder other than the home is not recognized.
# This table in a chat does not count; a chat that lists worktrees another way does.
#
# Usage: worktree-audit.sh [-b|--base <ref>] [repo-path]
#   repo-path defaults to the current repo.
#   -b sets the ref the MERGED column checks against (e.g. origin/integration).
#   Without it the base is origin/HEAD, then origin/main, then origin/master.
#   origin/HEAD is the remote's default branch, not necessarily the branch PRs
#   merge into; pass -b when they differ.
set -u

# With HOME unset, ~ is the home folder in the password database.
[ -n "${HOME:-}" ] || HOME=$(unset HOME; echo ~)

base=""
while [ $# -gt 0 ]; do
	case "$1" in
	-b|--base) [ $# -ge 2 ] || { echo "error: $1 needs a ref" >&2; exit 2; }; base="$2"; shift 2 ;;
	-h|--help) sed -n '2,/^set -u/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
	-*) echo "error: unknown option: $1" >&2; exit 2 ;;
	*) break ;;
	esac
done

repo="${1:-$(git rev-parse --show-toplevel 2>/dev/null)}"
[ -z "$repo" ] && { echo "not in a git repo; pass a repo path" >&2; exit 1; }
cd "$repo" || exit 1
# An exported GIT_DIR would point every git -C below at the same repo.
unset $(git rev-parse --local-env-vars)
# Without this, git status rewrites the index of the worktree it reads.
export GIT_OPTIONAL_LOCKS=0
git rev-parse --git-dir >/dev/null 2>&1 || { echo "error: not a git repo: $repo" >&2; exit 1; }

tmp=$(mktemp -d) || exit 1
trap 'rm -rf "$tmp"' EXIT

# A path on one line, escaped when it holds a tab, newline or other control character.
show() { case "$1" in *[[:cntrl:]]*) printf '%q' "$1" ;; *) printf '%s' "$1" ;; esac; }
# Each cause goes to stderr once.
touch "$tmp/warned"
warn() {
	grep -qxF -e "$1" "$tmp/warned" && return
	printf '%s\n' "$1" >> "$tmp/warned"
	printf 'warn: %s\n' "$1" >&2
}

# Main worktree is the first entry; everything else is a candidate. Without -z a
# path with a newline cannot be told apart, so there is no fallback.
git worktree list --porcelain -z > "$tmp/worktrees" 2>/dev/null \
	|| { echo "error: git worktree list --porcelain -z failed; it needs git 2.36 or newer" >&2; exit 1; }
IFS= read -r -d '' main_wt < "$tmp/worktrees"
main_wt=${main_wt#worktree }
# For a submodule or a --separate-git-dir repo, git lists the git folder there.
# Chats ran in the checkout. A submodule's git folder names it; the other kind is
# known only from inside the checkout. A bare repo has none.
main_dir=$main_wt
if [ "$(git -C "$main_wt" rev-parse --is-bare-repository 2>/dev/null)" != true ]; then
	main_dir=$(git -C "$main_wt" rev-parse --show-toplevel 2>/dev/null)
	if [ "$(git rev-parse --absolute-git-dir)" -ef "$(git rev-parse --git-common-dir)" ]; then
		top=$(git rev-parse --show-toplevel 2>/dev/null) && main_dir=$top
	fi
fi

if [ -z "$base" ]; then
	for cand in "$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null)" origin/main origin/master; do
		[ -n "$cand" ] && git rev-parse --verify --quiet "$cand^{commit}" >/dev/null && { base="$cand"; break; }
	done
	[ -z "$base" ] && { echo "error: no base ref (origin/HEAD, origin/main, origin/master all missing); pass -b <ref>" >&2; exit 1; }
	echo "warn: no -b given; MERGED checks against $base" >&2
fi

# The base drives the merge check. The fetch is best-effort (stale is fine for
# a first pass) and runs before the check, since -b may name a branch not
# fetched yet. The explicit refspec creates it even in a single-branch clone.
case "$base" in
origin/*) git fetch origin "+refs/heads/${base#origin/}:refs/remotes/$base" --quiet 2>/dev/null \
	|| echo "warn: could not fetch $base; merged column may be stale" >&2 ;;
esac
git rev-parse --verify --quiet "$base^{commit}" >/dev/null 2>&1 || { echo "error: base ref not found: $base" >&2; exit 1; }

# GNU coreutils (Linux, Homebrew gnubin) reads `stat -f` as file system status
# and `date -r` as a file, so pick the stat and date flags once.
if stat -c %Y / >/dev/null 2>&1; then
	stat_fmt=(-L -c %Y); fmt_day() { date -d "@$1" '+%Y-%m-%d'; }
else
	stat_fmt=(-L -f %m); fmt_day() { date -r "$1" '+%Y-%m-%d'; }
fi

# Writes the PRs that gh lists for the given filters to file $1, as [{number,
# state, head}] with a lowercase state. Fails when one may be missing: gh failed,
# or it returned $2, the limit. A repo with no remote has no PRs.
remotes=$(git remote) || remotes=unknown
read_prs() {
	local out=$1 limit=$2; shift 2
	echo "[]" > "$out"
	[ -n "$remotes" ] || return 0
	if ! { gh pr list "$@" --limit "$limit" --json number,state,headRefName < /dev/null > "$tmp/gh" 2>/dev/null \
		&& jq -es 'if length == 1 and (.[0] | type) == "array" then .[0] else error end
			| map({number, state: (.state | ascii_downcase), head: .headRefName})' "$tmp/gh" > "$out" 2>/dev/null; }; then
		echo "[]" > "$out"; warn "could not read PRs (needs gh, logged in, and jq)"; return 1
	fi
	jq -e --argjson limit "$limit" 'length < $limit' "$out" >/dev/null \
		|| { warn "gh returned $limit PRs, so some are missing"; return 1; }
}

# Your own PRs, fetched once. Open PRs from others are looked up per branch below.
# Someone else's closed PR says nothing about this worktree, so it is not read.
prs="$tmp/prs"; prs_complete=yes
read_prs "$prs" 1000 --author "@me" --state all || prs_complete=no

# The home folder as written and with links resolved; git lists worktrees resolved.
home=${HOME%/}
home_real=$(cd -- "$HOME" >/dev/null 2>&1 && pwd -P) || home_real=$home
home_real=${home_real%/}

# Transcripts are <projects>/<slug>/**/*.jsonl, where the slug is the absolute
# path of the directory the session started in, with every character other than a
# letter or digit turned into -. A slug over 200 characters is cut there and gets
# - and a hash.
projects="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
chats_searchable=yes
for tool in jq rg; do
	command -v "$tool" >/dev/null || { warn "$tool is missing, so no transcript was read"; chats_searchable=no; }
done
[ -d "$projects" ] && [ -r "$projects" ] && [ -x "$projects" ] \
	|| { warn "cannot read the transcripts folder $(show "$projects")"; chats_searchable=no; }

# Whether a session in folder $1 started in $2 or below it: yes, no, or nothing
# when that cannot be told. Every transcript counts, since /w/app/web and
# /w/app-web share a folder. Reads each up to the first directory it records.
ran_in() {
	local f ran places="" any=no broken=no
	[ -d "$1" ] && find -L "$1" \( -type f -o -type l \) -name '*.jsonl' -print0 > "$tmp/found" 2>/dev/null || return
	while IFS= read -r -d '' f; do
		any=yes
		ran=$(jq -rn --arg p "$2" 'first(inputs | objects | .cwd | strings)
			| if . == $p or startswith($p + "/") then "yes" else "no" end' "$f" 2>/dev/null) || broken=yes
		[ "$ran" = yes ] && { echo yes; return; }
		places+=$ran
	done < "$tmp/found"
	[ "$broken" = no ] && { [ "$any" = no ] || [ -n "$places" ]; } && echo no
}

# Adds a transcript folder to dirs, once. Fails when part of it cannot be read
# or a transcript is not JSON lines. No folder means no chat started there.
add_folder() {
	local dir f ok=0
	[ -e "$1" ] || [ -L "$1" ] || return 0
	for dir in ${dirs[@]+"${dirs[@]}"}; do [ "$dir" = "$1" ] && return 0; done
	[ -d "$1" ] || { warn "not a folder: $(show "$1")"; return 1; }
	dirs+=("$1")
	find -L "$1" \( -type f -o -type l \) -name '*.jsonl' -print0 > "$tmp/found" 2>/dev/null \
		|| { warn "cannot read all of $(show "$1")"; ok=1; }
	while IFS= read -r -d '' f; do
		jq -en 'reduce inputs as $l (false; if $l | type == "object" then true else error end)' "$f" >/dev/null 2>&1 \
			|| { warn "cannot read or parse transcript $(show "$f")"; ok=1; }
	done < "$tmp/found"
	return $ok
}

# Adds the transcript folders of sessions started in $1 or below it. Fails when
# some of them may have been missed.
add_chats() {
	local slug dir ok=0
	# jq replaces bytes that are not UTF-8, and Claude Code may record combining
	# marks in their composed form. Neither path can be searched for.
	[ "$(jq -rn --arg p "$1" '$p | select(test("\\p{M}") | not)' 2>/dev/null)" = "$1" ] \
		|| { warn "cannot search transcripts for the path $(show "$1")"; return 1; }
	# JavaScript counts a character above U+FFFF as two.
	slug=$(jq -rn --arg p "$1" '$p | explode | map(if . > 65535 then 45, 45
		elif (. >= 48 and . <= 57) or (. >= 65 and . <= 90) or (. >= 97 and . <= 122) then . else 45 end) | implode') || return 1
	if [ ${#slug} -le 200 ]; then add_folder "$projects/$slug" || ok=1; fi
	# A subfolder's slug starts the same way, and so do other projects', so keep a
	# folder only if a session in it ran here.
	for dir in "$projects/${slug:0:200}"-*; do
		[ -e "$dir" ] || [ -L "$dir" ] || continue
		case "$(ran_in "$dir" "$1")" in
		yes) add_folder "$dir" || ok=1 ;;
		no) ;;
		*) warn "cannot tell which project $(show "$dir") belongs to"; ok=1 ;;
		esac
	done
	return $ok
}

dirs=(); chats_readable=$chats_searchable
if [ "$chats_searchable" = yes ]; then
	if [ -d "$main_dir" ]; then add_chats "$main_dir" || chats_readable=no
	else warn "cannot find the main checkout, so its chats were not read; run this from inside it"; chats_readable=no; fi
	# These two variables together give the folder a fixed name.
	if [ -n "${CLAUDE_CONFIG_DIR:-}" ] && [ -n "${CLAUDE_CODE_PROJECT_DIR_NAME:-}" ]; then
		add_folder "$projects/$CLAUDE_CODE_PROJECT_DIR_NAME" || chats_readable=no
	fi
fi
main_dirs=(${dirs[@]+"${dirs[@]}"})

now=$(date +%s)

echo "# base: $base"
printf "SIZE\tAGE\tMERGED\tDIRTY\tREMOTE\tPR\tLAST_CHAT\tBUCKET\tWORKTREE\n"

while IFS= read -r -d '' line; do
	case "$line" in
	"worktree "*) wt=${line#worktree }; locked=no; continue ;;
	locked|"locked "*) locked=yes; continue ;;
	"") ;; # the end of one worktree's lines
	*) continue ;;
	esac
	[ "$wt" = "$main_wt" ] && continue
	name=$(show "$wt")
	# Set to no when an input that decides the bucket could not be read.
	known=$chats_readable
	[ "$name" = "$wt" ] || { warn "path does not fit on one row: $name"; known=no; }
	# Claude Code locks a worktree while an agent or background session runs in it.
	[ "$locked" = no ] || { warn "$name is locked, so it may be in use"; known=no; }

	size=$(du -sh "$wt" 2>/dev/null | head -n 1 | cut -f1)
	# In a worktree that lost its .git file, git answers for the repo around it.
	top=$(git -C "$wt" rev-parse --show-toplevel 2>/dev/null)
	head=$(git -C "$wt" rev-parse --verify --quiet HEAD 2>/dev/null)
	if [ -z "$head" ] || ! [ "$top" -ef "$wt" ]; then
		warn "git cannot read the worktree $name"; known=no; head=""
	fi
	head_ts=$(git -C "$wt" log -1 --format='%ct' "$head" 2>/dev/null || echo 0)
	age=$([ "$head_ts" -gt 0 ] 2>/dev/null && echo "$(( (now - head_ts) / 86400 ))d" || echo "?")

	# Squash-merged branches are not ancestors of the base, so PR state is the
	# real signal; merge-base only catches fast-forward/rebase merges.
	merged="?"
	if [ -n "$head" ]; then
		git merge-base --is-ancestor "$head" "$base" 2>/dev/null
		case $? in 0) merged=YES ;; 1) merged=no ;;
		*) known=no; warn "cannot check whether $name is merged" ;; esac
	fi

	# Distinguish real WIP (tracked edits) from disposable untracked scratch.
	if [ -z "$head" ]; then dirty="?"
	elif ! porcelain=$(git -C "$wt" status --porcelain 2>/dev/null); then
		dirty="?"; known=no; warn "cannot read git status in $name"
	elif [ -z "$porcelain" ]; then dirty=clean
	elif printf '%s\n' "$porcelain" | grep -qv '^??'; then
		dirty="wip:$(printf '%s\n' "$porcelain" | grep -cv '^??')"
	else dirty="scratch:$(printf '%s\n' "$porcelain" | grep -c '^??')"; fi

	# Git keeps the state of a paused or conflicted operation in the worktree's own
	# git folder. A conflict in a rebase also sets CHERRY_PICK_HEAD, and a series of
	# picks or reverts can stop with only sequencer/ left.
	busy=""; gitdir=""
	if [ -n "$head" ]; then
		if ! gitdir=$(git -C "$wt" rev-parse --absolute-git-dir 2>/dev/null); then
			warn "cannot check for a rebase or merge in $name"; known=no
		elif [ -e "$gitdir/rebase-apply/applying" ]; then busy="git am"
		elif [ -e "$gitdir/rebase-merge" ] || [ -e "$gitdir/rebase-apply" ]; then busy=rebase
		elif [ -e "$gitdir/MERGE_HEAD" ]; then busy=merge
		# These two are refs, so they are not files in every ref format.
		elif git -C "$wt" rev-parse --verify --quiet CHERRY_PICK_HEAD >/dev/null 2>&1; then busy=cherry-pick
		elif git -C "$wt" rev-parse --verify --quiet REVERT_HEAD >/dev/null 2>&1; then busy=revert
		elif [ -e "$gitdir/sequencer" ]; then busy="cherry-pick or revert"
		elif [ -e "$gitdir/BISECT_LOG" ]; then busy=bisect; fi
		[ -z "$busy" ] || warn "$name has a $busy in progress"
	fi

	# The full ref, since --short adds heads/ when a tag has the same name.
	branch=$(git -C "$wt" symbolic-ref --quiet HEAD 2>/dev/null); branch=${branch#refs/heads/}
	if [ -z "$head" ]; then branch=""; remote="?"
	elif [ -z "$branch" ]; then remote=detached
	elif git -C "$wt" show-ref --verify --quiet "refs/remotes/origin/$branch"; then
		[ "$(git -C "$wt" rev-parse "origin/$branch" 2>/dev/null)" = "$head" ] \
			&& remote=pushed \
			|| remote="ahead$(git -C "$wt" rev-list --count "origin/$branch..HEAD" 2>/dev/null)"
	else remote=no-remote; fi

	# A rebase or bisect detaches HEAD and keeps the name of the branch it left. A
	# bisect writes it without refs/heads/, and either may have started detached.
	if [ -n "$busy" ] && [ -z "$branch" ]; then
		for left in rebase-merge/head-name rebase-apply/head-name BISECT_START; do
			[ -e "$gitdir/$left" ] && { branch=$(cat "$gitdir/$left" 2>/dev/null); break; }
		done
		branch=${branch#refs/heads/}
		git show-ref --verify --quiet "refs/heads/$branch" || branch=""
	fi

	# An open PR wins over a newer closed one from the same branch. gh matches the
	# branch name alone, so a fork's PR counts too.
	pr="-"
	if [ -n "$branch" ]; then
		open_complete=yes
		read_prs "$tmp/open" 100 --head "$branch" --state open || open_complete=no
		pr=$(jq -rs --arg b "$branch" 'add | map(select(.head == $b)) | (map(select(.state == "open")) + .)[0]
			| if . then "#\(.number)/\(.state)" else "-" end' "$tmp/open" "$prs" 2>/dev/null)
		case "$pr" in */open) ;; *)
			if [ -z "$pr" ] || [ "$open_complete" = no ] || [ "$pr$prs_complete" = "-no" ]; then pr="?"; known=no; fi ;;
		esac
	fi

	# Most recent chat whose transcript names this worktree. After the path comes
	# a character that cannot continue the name, so glint-482 does not match
	# glint-482-r37 or glint-482.old. "glint-482." at the end of a sentence does.
	# A path right after a tab, \t in JSON, is a row of this script's own table.
	# After an even number of backslashes the t is a letter.
	last="-"; last_ts=0; dirs=(${main_dirs[@]+"${main_dirs[@]}"})
	if [ "$chats_searchable" = yes ]; then add_chats "$wt" || known=no; fi
	if [ ${#dirs[@]} -gt 0 ]; then
		# The path as a regex. Shell and JSON, also JSON inside JSON, may put a run of
		# quotes and backslashes before any character, and / may be // or /./. A single
		# backslash before a letter is no part of the path: it is \n or \t in JSON.
		# A worktree below the home folder may also start with the home as written, or
		# with ~, ~user, $HOME or ${HOME}. The table has no such row.
		before='(?-u:^|[^t]|(^|[^\\])(\\\\)*t)'; quote="[\"']"; run="[\"'\\\\]*"
		named=$(jq -rn --arg p "$wt" --arg home "$home" --arg real "$home_real" \
			--arg before "$before" --arg quote "$quote" --arg run "$run" '
			def regex: [explode[] | [.] | implode
				| if . == "/" then "\($run)/(\($run)(\\.\($run))?/)*"
				elif test("[A-Za-z0-9]") then "(\($run)\($quote))?(\\\\\\\\)*\(.)"
				else $run + ((if . == "\"" or . == "\\" then . else tojson[1:-1] end)
					| gsub("(?<m>[\\\\.*+?()|{}\\[\\]^$])"; "\\\(.m)")) end] | add;
			[$home, $real | . as $h | $p | select(startswith($h + "/")) | .[($h | length):]] | unique as $below
			| ([$p, $home + $below[]] | unique | map($before + regex)) + ($below | map("(~[A-Za-z0-9._-]*|HOME\\}?)" + regex))
			| join("|")')
		rg -l0 --no-config --no-ignore --hidden -aL -g '*.jsonl' -e "(${named})[._-]*(?-u:[^A-Za-z0-9._-]|\$)" -- "${dirs[@]}" > "$tmp/hits" 2>/dev/null
		[ $? -le 1 ] || { warn "rg could not search every transcript"; known=no; }
		if [ -s "$tmp/hits" ]; then
			xargs -0 stat "${stat_fmt[@]}" < "$tmp/hits" > "$tmp/times" 2>/dev/null \
				|| { warn "cannot read the date of a transcript"; known=no; }
			last_ts=$(sort -rn "$tmp/times" | head -n 1); last_ts=${last_ts:-0}
			last=$(fmt_day "$last_ts" 2>/dev/null)
		fi
	fi
	recent=$([ "$last_ts" -gt 0 ] 2>/dev/null && [ $(( (now - last_ts) / 86400 )) -le 4 ] && echo yes || echo no)

	if [ -n "$busy" ]; then bucket="unknown, check by hand"
	else case "$dirty" in wip:*) bucket=hold-wip ;; *)
		case "$pr" in */open) bucket=hold-open-pr ;; *)
			if [ "$recent" = yes ]; then bucket=verify-recent-chat
			elif [ "$known" = no ]; then bucket="unknown, check by hand"
			elif [ "$merged" = YES ] || [ "$pr" != "-" ]; then bucket=safe
			else bucket=review; fi ;;
		esac ;;
	esac; fi

	printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
		"${size:-?}" "$age" "$merged" "$dirty" "$remote" "$pr" "$last" "$bucket" "$name"
done < "$tmp/worktrees" | sort -t$'\t' -k1,1 -rh
