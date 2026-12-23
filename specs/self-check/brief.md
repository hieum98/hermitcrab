# Brief: Codex checks itself after a sync

| # | Builds | Requirements | Done when |
|---|---|---|---|
| 1 | One list, one yes, own words, `--yes`, the report | R14 to R19 | A first port of a full setup needs one key. All earlier tests still hold |
| 2 | The arrival check, `hermitcrab check` | R1 to R5 | With the real Codex: a full port reports every item as loaded, and each of 6 planted faults is named (override file, broken settings, missing program, missing variable, server switched off, skill removed) |
| 3 | The fit check and kept fixes | R6 to R13 | The Sonnet line gets a fix, `CLAUDE.md` stays the same, a second sync doesn't ask, and undo puts everything back. 40 made-up lines, half of them harmless: every misfit found, at most 2 false alarms |

**Run plan.** No bulk jobs and no paid calls. Codex runs here against a stand-in for the model.

**Stop early if** the real Codex can't be kept from running commands during the check; a fix would need a change to `CLAUDE.md`; a step needs an account.

**Foreseeable forks**
- A Codex update changes its debug commands -> stay on 0.179.0 for tests, and R3 covers the user.
- The fixed rules raise too many false alarms -> keep only model names, tool names and paths, and leave the rest to Codex.
