# Log

## Before the freeze
- 2026-12-22: A first draft of this spec covered blueprint tasks 1 to 4 and followed the older SDD copy on GitHub. Hieu pointed to the newer one on Talapas. Redone as one feature of four milestones, because the newer rules plan one run per feature.
- 2026-12-22: Draft tests and stubs from that attempt are in `test/` and `src/`. They are not locked, and get rewritten against the approved spec.
- 2026-12-22: Ran Codex 0.179.0 without a sign-in in a made-up home. It listed both planned servers, showed the `AGENTS.md` text, and listed skills by name only.
- 2026-12-22 19:48 UTC: Hieu approved core.md and brief.md ("Start building"). The run starts here.
- M1. Decided: a key-looking value is found by name (`--api-key`, `?token=`), by known prefix, or by looking random. It errs on leaving a server out.
- M1. Decided: a link inside a skill that leads out of that skill is not followed, because it could pull a private file into the store. The skill's own folder may be a link.
- M1. Decided: `@openai/codex` is a development dependency, so the real program checks every plan. It never signs in and never calls a model.
- M1. Decided: the end mark of a section carries a hash of the section. If the user edits Hermitcrab's part, their edit stays and is reported.
- M1. Found: one rule with a broken header makes rulesync drop every rule, with only a console line. Fixed by rewriting each header before rulesync sees it, and by checking that every file staged comes back. Tests added first.
- M1. T1 to T3 share one snapshot: the reader was built in one piece.
- M1. Departure from the sketch, allowed by the brief's first fork: MCP servers are written for Codex by hand (`codex/servers.ts`). rulesync wrote key references Codex passes on literally, and SSE servers as if they were ordinary ones. It still converts rules, skills and subagents.
- M1. Decided: a description nobody wrote becomes the first paragraph of the skill or command, as Claude Code does.
- M1. Decided: `$1` in a command is put into words like `$ARGUMENTS`.
