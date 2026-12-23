# Coverage: Codex checks itself after a sync

| R | Tests | Result |
|---|---|---|
| R14, R15 | `one-list` (10) | pass |
| R16 | `one-list` (3), `reviewed` (3, a paste into the terminal's own code) | pass |
| R17 | `one-list` (1) | pass |
| R18 | `one-list` (3), `reviewed` (2) | pass |
| R19 | `one-list` (2), `reviewed` (2) | pass |
| R1 | `arrived` (7), `reviewed` (4), all with the real Codex | pass |
| R2 | `arrived` (3), `reviewed` (2), with the real Codex | pass |
| R3 | `arrived` (4), `reviewed` (1, a program that hangs) | pass |
| R4, R5 | `arrived` (3), `reviewed` (1) | pass |
| R6 | `fits` (3, one with 40 lines), `reviewed` (13) | pass |
| R7, R8, R12 | `fits` (8), `reviewed` (2), the real Codex with a stand-in for the model | pass |
| R9 to R11, R13 | `fits` (11), `reviewed` (8) | pass |

Converge: every step of the core map exists.
