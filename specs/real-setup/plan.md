<!-- from: spec.md@52d7cdf7 core.md@747746e4 brief.md@0d64d4d7 -->
# Plan: what the first real setup showed

No new packages. Built on the first three parts; their plans and invariants still hold, except where spec.md says MODIFIED.

## Core map
| Step of the sketch | File | Function | Fixed in |
|---|---|---|---|
| Which memory counts where | `connectors/claude-code/memory.ts` | `collectMemory` | M1 |
| Project folders and their names | `connectors/claude-code/projects.ts` | `readProjects(home)`, `placesByName(projects)`, `nameOf(slug, homes)` | M1 |
| Grouped by project and file, folders named in the block | `connectors/codex/about.ts` | `writeAbout(facts, skillName, canBlock, places)` | M1 |
| A fact keeps the place of its line, so the order holds | `cli/compare.ts`, `cli/push.ts` | `standAt`, `differs` | M1 |
| Memory is left as it is | `cli/fit.ts` | `decisionFor` | M1 |
| Bare model names in quotes and code | `connectors/codex/misfits.ts` | `judge` | M1 |
| A link for each project | `connectors/codex/links.ts` | `planLinks(home, written, refused, again)` | M2 |
| Made and undone like every other change | `apply/apply.ts` | `applyPlan`, `putBack`, `Change.link` | M2 |
| Turned down for good | `machine/refused.ts` | `readRefused`, `writeRefused` | M2 |
| Links in the one list | `cli/move.ts` | `make` | M2 |
| What plugins and the account bring | `connectors/claude-code/elsewhere.ts` | `listElsewhere(home, settings)`, `accountFolders(home)` | M3 |

## Shapes
- `Change.link?: string`: the change is a link with this relative target. Then `path` is absolute, `before` is null and `after` holds the target's text. M2.
- `applyPlan` returns `{ run, missed }`. `missed` holds each link that couldn't be made, with the error and whether it can pass. `run` is empty when nothing was written. M2.
- `Item.made?: string` in a manifest: which link this run made (inode and time). Undo removes only that one. M2.
- `Item.gone?: true` in a manifest: the user had deleted this link before the undo began, so it stays known. M3.
- `undoLast` and `putBackCutOff` return `{ restored, skipped, stuck? }`; `stuck`: links in a folder that can't be reached or written. M2.
- `planLinks` returns `{ changes, leftOut, limits }`; `limits` holds the notes that go with one link. M2.
- A path in a plan, in `written.json` or in a manifest is relative to the home folder, or absolute for a project's link. M2.
- `refused.json` in the machine folder: `{ links: string[] }`. M2.

## Invariants
- Outside the home folder, only `AGENTS.md` links are made, and only by `symlink`, which never replaces anything.
- Folder names never go into the store. `planCodex` reads them afresh each time.
- A fact's text in the store and in Codex is the user's, unless the user picked a fix.
- Codex is written from what the store holds after the save, never from more.
- One project that can't be read, written or reached never stops a run or an undo.
- Codex is still only started in an empty temporary folder, never in a project.
