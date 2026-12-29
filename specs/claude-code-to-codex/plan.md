<!-- from: spec.md@44b1ae90 core.md@e66a76f8 brief.md@a3397d45 -->
# Plan: Claude Code to Codex

Exact versions: rulesync 53.1.0, zod 4.6.7, commander 15.1.0, fflate 0.8.4, smol-toml 1.9.1, yaml 2.9.1. For development: typescript 7.1.2, vitest 5.1.2, fast-check 5.0.1 (fixed seeds), tsdown 0.23.11, @vitest/coverage-v8 5.1.2, @types/node 24.19.5, @openai/codex 0.179.0 (tests only).

## Core map
| Step of the sketch | File | Function | Fixed in |
|---|---|---|---|
| Throwaway copy | `bridge/temp-home.ts` | `withTempHome(fn)` | M1 |
| rulesync in its own process | `bridge/rulesync.ts`, `worker.ts` | `runRulesync(home, job)` | M1 |
| Names for keys, pull in @files, setup out | `connectors/claude-code/` | `collectClaudeCode(home, written): Setup` | M1 |
| Memory to facts | `connectors/claude-code/memory.ts` | `collectMemory(home, today): { found, leftOut, wasRead }` | M3 |
| Compare with last agreed | `core/match.ts`, `core/merge.ts` | `matchFacts`, `mergeSetup` | M2 |
| Local store | `stores/local.ts` | `Store.read`, `Store.write` | M2 |
| Fit for Codex, clashes, plan | `connectors/codex/plan.ts` | `planCodex(setup, home, written, facts?): Plan` | M1, facts in M3 |
| Block and about-me | `connectors/codex/about.ts` | `aboutBlock`, `aboutSkill` | M3 |
| Back up, write, undo | `apply/` | `applyPlan`, `undoLast` | M2 |
| Commands | `cli/run.ts`, `push.ts`, `pull.ts`, `compare.ts` | `run(args, world): exit code` | M4 |

`guard/keys.ts` finds text that looks like a key (M1). `machine/` holds folders and lock (M2), and `state.ts`: what this computer and the store last agreed on (M4).

## Shapes (`core/types.ts`)
- `Setup { files: Map<path, { bytes, executable }>, keys: { name, usedBy }[], leftOut: { item, reason }[], unread?: path[] }`, in rulesync's layout. `unread` holds what couldn't be read this time, so its absence is never taken for a removal. M1.
- `Change { path, action, before, after, executable, why, runs }`, `Plan { target, changes, leftOut }`. M1.
- `Written`: path -> hash of what Hermitcrab last wrote. M1.
- `Fact { id, text, kind, scope, home, status, sources: { ai, ref, date }[], approved, updated, replaces, under? }`. M2; `under`, the heading it stood below, M3.
- `Contents { setup: Map, keys, facts, clashes, factClashes?, version }`: what a store holds. `version` names the latest snapshots of each half. M2.
- A snapshot is one JSON file naming its parents; file contents stand beside it, named by hash. Both halves use this form. M2.
- `runs/<id>/`: `manifest.json` and backups. State goes applying -> done -> undoing -> undone, or applying -> put-back, so a cut-off run is found and put back. M2.

## Invariants
- Only `apply/` writes to an AI's files. Connectors read, and write only inside `withTempHome`.
- In a file shared with the user, Hermitcrab owns only a marked section. Its end mark carries hashes of what Hermitcrab wrote, so an edit by the user is noticed and kept. In `config.toml` there is one hash per server, because Codex adds its own servers in between.
- A file that can't be read, isn't UTF-8 or leads into Claude Code's own folder is left alone and listed.
- Key values are replaced before rulesync starts, and appear in no result, warning or error.
- Paths in a plan are relative to the home folder and stay inside it. Only a project's link has a full path (real-setup R9).
- Lists are sorted, so the same input gives the same bytes.

- A run that only looks (`--dry-run`, no terminal, `status`) takes no lock and writes nothing outside a temporary folder.
- Everything shown goes through `safe()`: no control signs, and nothing that looks like a key.
- State is written after the store, and a fact or file counts as removed only if this computer had it at an earlier push.
