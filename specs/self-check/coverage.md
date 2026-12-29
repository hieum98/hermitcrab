# Coverage: Codex checks itself after a sync

| R | Tests | Result |
|---|---|---|
| R14, R15 | `cli/one-list` (10) | pass |
| R16 | `cli/one-list` (3), `cli/terminal` (3, a paste into the terminal's own code) | pass |
| R17 | `cli/one-list` (1) | pass |
| R18 | `cli/one-list` (3), `cli/fix-answers` (2) | pass |
| R19 | `cli/one-list` (2), `cli/fix-answers`, `codex/arrived-more` (2) | pass |
| R1 | `codex/arrived` (7), `codex/arrived-more` (4), all with the real Codex | pass |
| R2 | `codex/arrived` (3), `codex/arrived-more` (2), with the real Codex | pass |
| R3 | `codex/arrived` (4), `codex/arrived-more` (1, a program that hangs) | pass |
| R4, R5 | `codex/arrived` (3), `codex/arrived-more` (1) | pass |
| R6 | `codex/fits` (3, one with 40 lines), `codex/fits-more` (13) | pass |
| R7, R8, R12 | `codex/fits` (8), `cli/fix-answers`, `codex/fits-more` (2), the real Codex with a stand-in for the model | pass |
| R9 to R11, R13 | `codex/fits` (11), `cli/fix-answers`, `claude-code/own-files`, `codex/fits-more` (8) | pass |

Converge: every step of the core map exists.
