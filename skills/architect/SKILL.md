---
name: architect
description: "Sketch types, signatures, and module structure before code, then stay in the loop while implementation fills in. Use for /architect, 'architect this', 'design this', or non-trivial work where jumping to code would lock in the wrong shape."
disable-model-invocation: true
---

# Architect

Before writing code, trace every system the change touches, then sketch two different shapes for it (types, signatures, module boundaries) and pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat.

For a large or contested design, run the [**arena**](../arena/SKILL.md) skill instead of sketching alone. If you hand the sketch to a subagent, set `model` and `effort` on the `Agent` call from the `architect, blast-radius, multi-phase plan, figure-it-out framing, formal verification` line in `~/.claude/rules/pstack-models.md` (default `opus high`).
