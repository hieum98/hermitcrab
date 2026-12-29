# Coverage

## Milestone 1
| R | Tests | Result |
|---|---|---|
| R1 | `bridge/isolation` (7) | pass |
| R2, R3 | `claude-code/collect` (10) | pass |
| R4 | `claude-code/server-keys` (9), `guard/keys` (20) | pass |
| R5 | `claude-code/imports` (9) | pass |
| R6, R7 | `codex/plan` (10) | pass |
| R8, R9 | `codex/repeat` (9) | pass |
| R10 | `codex/servers` (9) | pass |
| R11, R12 | `codex/losses` (10) | pass |
| R13 | `chatgpt/export` (5), `chatgpt/foxpack` (16) | pass |
| R14 | `package/package` (2) | pass |
| R15 | `codex/real-codex` (2), against Codex 0.179.0 | pass |

Converge: every step of the core map for milestone 1 exists. One departure, logged: servers are written by hand.

Review tests: `claude-code/server-keys-more`, `codex/plan-more`, `chatgpt/not-plain-text` (42), across R1 to R13.

## Milestone 2
| R | Tests | Result |
|---|---|---|
| R16 | `machine/machine` (5), `stores/store` (1), `stores/two-computers` (1) | pass |
| R17 | `machine/machine` (5), `machine/lock` (2, with six processes) | pass |
| R18 | `core/match` (15), `core/match-more` (2) | pass |
| R19 | `core/merge` (16) | pass |
| R20 | `stores/store` (15), `stores/two-computers` (5) | pass |
| R21 | `apply/apply` (9), `apply/apply-more` (2) | pass |
| R22 | `apply/apply` (6), `apply/apply-more` (4) | pass |

## Milestone 3
| R | Tests | Result |
|---|---|---|
| R23 | `claude-code/memory` (17) | pass |
| R24 | `codex/about` (9), with the real Codex once | pass |
| R25 | `codex/about` (2), with the real Codex once | pass, except that the spec's reason is wrong: Codex warns, it doesn't cut |
| R26 | `codex/about` (2) | pass |

Review tests: `claude-code/own-output`, `codex/about-more`, `claude-code/memory-more`, `stores/one-fact-two-computers` (33), across R19, R20, R23, R24, R26 and R32.

## Milestone 4
| R | Tests | Result |
|---|---|---|
| R27 | `cli/push` (16), `cli/push-more` (2) | pass |
| R28 | `cli/pull` (5) | pass |
| R29 | `cli/pull` (4), `package/packed` (1), with the real Codex twice | pass |
| R30 | `cli/pull` (5) | pass |
| R31 | `cli/exit-codes` (8), four with the real program, two of those in a real terminal | pass |
| R32 | `cli/keys` (5, one with 20 planted keys in 4 random sets), `cli/push-more` (2) | pass |
| R33 | `cli/cut-off` (2, one stops the run at every write) | pass |

Review tests: `guard/key-shapes-more`, `cli/memory-answers`, `cli/servers`, `cli/screen`, `cli/cut-off-recovery`, `cli/port-more` (62) and `cli/cut-off-more` (2), across R18, R24, R26 to R33 and D7; `cli/servers`, `cli/memory-lines`, `cli/odd-input` (26), with one that makes random edits over many runs.

All tests: 469 pass. Lines covered: 96.8%. `terminal.ts` and `main.ts` run as a separate program in the tests, so the count doesn't see them.

Converge, all milestones: every step of the core map exists, and nothing in `src/` stands outside it. Two departures from the core idea's sketch, both logged: MCP servers for Codex are written by hand, and what this computer agreed on is kept beside the store.
