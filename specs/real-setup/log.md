# Log: what the first real setup showed

- 2026-12-28 Handoff. Node 24.24 under nvm, Codex 0.179.0. 698 of 699 tests passed, one failed on a busy login node (R15).
- Nobody has a store yet, so there is no step that moves old scopes over: feedback saved as "every project" before R3 would show up as changed.
- `planCodex` looks up the project folders itself, so the plan and `check` can't disagree.
- Folder names also stand in Hermitcrab's own folder on this computer (`written.json`, the undo list, `refused.json`), since undo needs them. R13 names only the personal half and Codex. For the packet.
- Locked test changed: `memory`, `test_r3_feedback_stays_with_its_project...` expected the folder's path as a heading, but never made that folder. R5 says such a project keeps its plain name. The test now makes the folder.
- Marked as expected to fail, because R3 changes what they check: `claude-code-to-codex/memory` `test_r23_type_feedback` (taken out of its table for that) and `claude-code-to-codex/review-3` `test_r23_a_colon_in_the_description_keeps_the_type_*` (3). Their lock was renewed. For the test merge.
- The suite runs from a copy in the login node's `/tmp`, since starting programs from the shared disk is slow. Same tests, one run with 16 workers.

## Milestone 2
- Locked test changed: the helper `go` in `links` gave `--no-ai` to `push`, which doesn't have that option, so `test_r7_pull_offers_it_too...` never pushed.
- The arrival check doesn't start Codex in a project, since that could run what a project's own settings say. It checks that the link leads to a file, and says "Written, but Codex doesn't show whether it loaded". A test does start the real Codex in a made-up project.
- A disk that can't hold links is remembered like a "no", so it isn't tried at every run. `check --again` brings it back.
- Codex's limit for a project's file, measured with 0.179.0: 32,768 bytes, and the rest is dropped without a word.
- The files that a project's `CLAUDE.md` pulls in are named in the report, not copied: the link leads to the user's own file, which nobody changes.

## Milestone 3
- Locked test changed: `claude-code-to-codex/review-5` `test_r32_odd_lines_do_not_take_long` counts processor time (R15, with Hieu's answer of 2026-12-28).
- `skillOverrides` is applied to skills from the Claude account only. Claude Code doesn't apply it to a plugin's skills: on Hieu's computer research-desk's 7 skills are "off" there and are still offered in a session. So a plugin that's on is listed with all its skills.
- Of several account folders in `skills/synced`, the one updated last is listed. Which account is signed in stands in `~/.claude.json`, and R13 keeps that closed.
- The clauses that spec.md lists as MODIFIED are updated in the two earlier specs, and one invariant in the first plan. Upstream documents that still say something else, for Hieu to change: blueprint, "From `~/.claude.json`, copy only `mcpServers`" and the table row below it (folder names of projects too); design, the table with `CLAUDE.md` -> `~/.codex/AGENTS.md` (a project's `CLAUDE.md` -> a link beside it).
