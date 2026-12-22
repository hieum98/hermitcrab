# Coverage

## Milestone 1
| R | Tests | Result |
|---|---|---|
| R1 | `isolation` (7) | pass |
| R2, R3 | `collect` (10) | pass |
| R4 | `keys` (9), `guard` (20) | pass |
| R5 | `imports` (9) | pass |
| R6, R7 | `codex-plan` (10) | pass |
| R8, R9 | `repeat` (9) | pass |
| R10 | `servers` (9) | pass |
| R11, R12 | `losses` (10) | pass |
| R13 | `chatgpt` (5), `chatgpt-foxpack` (16) | pass |
| R14 | `package` (2) | pass |
| R15 | `real-codex` (2), against Codex 0.179.0 | pass |

Converge: every step of the core map for milestone 1 exists. One departure, logged: servers are written by hand.

Review tests: `review-1` (42), across R1 to R13.

## Milestone 2
| R | Tests | Result |
|---|---|---|
| R16 | `machine` (5), `store` (1), `review-2` (1) | pass |
| R17 | `machine` (5), `review-2` (2, with six processes) | pass |
| R18 | `match` (15), `review-2` (2) | pass |
| R19 | `merge` (16) | pass |
| R20 | `store` (15), `review-2` (5) | pass |
| R21 | `apply` (9), `review-2` (2) | pass |
| R22 | `apply` (6), `review-2` (4) | pass |

## Milestone 3
| R | Tests | Result |
|---|---|---|
| R23 | `memory` (17) | pass |
| R24 | `about` (9), with the real Codex once | pass |
| R25 | `about` (2), with the real Codex once | pass, except that the spec's reason is wrong: Codex warns, it doesn't cut |
| R26 | `about` (2) | pass |

Review tests: `review-3` (33), across R19, R20, R23, R24, R26 and R32.

## Milestone 4
| R | Tests | Result |
|---|---|---|
| R27 | `cli-push` (16), `cli-more` (2) | pass |
| R28 | `cli-pull` (5) | pass |
| R29 | `cli-pull` (4), `cli-packed` (1), with the real Codex twice | pass |
| R30 | `cli-pull` (5) | pass |
| R31 | `cli-codes` (8), four with the real program, two of those in a real terminal | pass |
| R32 | `cli-keys` (5, one with 20 planted keys in 4 random sets), `cli-more` (2) | pass |
| R33 | `cli-cut-off` (2, one stops the run at every write) | pass |

Review tests: `review-4` (62) and `cli-cut-off-more` (2), across R18, R24, R26 to R33 and D7; `review-5` (26), with one that makes random edits over many runs.

All tests: 469 pass. Lines covered: 96.8%. `terminal.ts` and `main.ts` run as a separate program in the tests, so the count doesn't see them.

Converge, all milestones: every step of the core map exists, and nothing in `src/` stands outside it. Two departures from the core idea's sketch, both logged: MCP servers for Codex are written by hand, and what this computer agreed on is kept beside the store.
