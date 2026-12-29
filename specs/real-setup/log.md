# Log: what the first real setup showed

- 2026-12-28 Handoff. Node 24.24 under nvm, Codex 0.179.0. 698 of 699 tests passed, one failed on a busy login node (R15).
- Nobody has a store yet, so there is no step that moves old scopes over: feedback saved as "every project" before R3 would show up as changed.
- `planCodex` looks up the project folders itself, so the plan and `check` can't disagree.
- Folder names also stand in Hermitcrab's own folder on this computer (`written.json`, the undo list, `refused.json`), since undo needs them. R13 names only the personal half and Codex. For the packet.
