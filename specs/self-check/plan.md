<!-- from: spec.md@3905db2b core.md@9ffd184d brief.md@9a468a97 -->
# Plan: Codex checks itself after a sync

No new packages. Built on `claude-code-to-codex`; its plan and invariants still hold.

## Core map
| Step of the sketch | File | Function | Fixed in |
|---|---|---|---|
| One list, suggested answers, one yes | `cli/review.ts` | `review(job, draft)`, `Decision` | M1 |
| Collect and compare, as a draft that can be made again | `cli/push.ts` | `gather(job): Gathered` | M1 |
| Show the plan for Codex, write it | `cli/pull.ts` | `showPlan`, `planFor` | M1 |
| The command as a whole, and the report | `cli/move.ts` | `move(job, what, env): exit code` | M1 |
| Did it arrive? | `connectors/codex/program.ts`, `loaded.ts` | `CodexProgram`, `whatLoaded(...)` | M2 |
| Fixed rules | `connectors/codex/misfits.ts` | `findMisfits(contents, codex): Misfit[]` | M3 |
| Codex reads | `connectors/codex/reads.ts` | `askCodex(...)` | M3 |
| Kept for Codex | `core/fixes.ts`, `stores/` | `applyFixes(contents, "codex")`, `Contents.fixes` | M3 |

## Shapes
- `Decision { id, group, name, lines, question, choices, suggested?, text?, apply(key, words?) }`. `text` is what the user's own words start from. M1.
- `Answers`: decision id -> `{ key, words? }`. A draft is made afresh from the answers each time, so an answer can be changed. M1.
- `Terminal.write(question): Promise<string>`: free text, ended by an empty line. M1.
- `Fix { ai, place, line, to: string | null, updated }`. `place` is a setup path or `fact:<id>`, `line` the whole line without outer spaces, `to: null` means "leave it". In the snapshots of the half its text belongs to. M3.

## Invariants
- What's written is the draft that was shown last, never one made after the yes.
- Codex is only started in an empty temporary folder. No shell command from a file is ever run.
- `CLAUDE.md` and every other file of Claude Code is only read.
