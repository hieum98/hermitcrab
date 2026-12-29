# Log: what the first real setup showed

- 2026-12-28 Handoff. Node 24.24 under nvm, Codex 0.179.0. 698 of 699 tests passed, one failed on a busy login node (R15).
- Nobody has a store yet, so there is no step that moves old scopes over: feedback saved as "every project" before R3 would show up as changed.
- `planCodex` looks up the project folders itself, so the plan and `check` can't disagree.
- Folder names also stand in Hermitcrab's own folder on this computer (`written.json`, the undo list, `refused.json`), since undo needs them. R13 names only the personal half and Codex. For the packet.
- Locked test changed: `memory`, `test_r3_feedback_stays_with_its_project...` expected the folder's path as a heading, but never made that folder. R5 says such a project keeps its plain name. The test now makes the folder.
- Marked as expected to fail, because R3 changes what they check: `claude-code-to-codex/memory` `test_r23_type_feedback` (taken out of its table for that) and `claude-code-to-codex/review-3` `test_r23_a_colon_in_the_description_keeps_the_type_*` (3). Their lock was renewed. For the test merge.
- The suite runs from a copy in the login node's `/tmp`, since starting programs from the shared disk is slow. Same tests, one run with 16 workers.
