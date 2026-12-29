# Review: what the first real setup showed

**Status.** All three milestones are built, and all 18 requirements are done. The five problems of the first dry run are gone. It's committed, and nothing was written to a real setup or a real project.

## Questions, answered on 2026-12-28: "as your recs"
1. **Commit?** Yes, on `sdd/real-setup`, and then on `main`.
2. **rulesync 57.0.0 and Secretlint 15.5.0: now or later?** Later, from 2027-01-04 on. Both pass every test, but both came out on the day of the run, and both read the whole setup before keys are taken out.
3. **May R14 say that a plugin's skills are listed also when `skillOverrides` switches them off?** Yes. Claude Code doesn't apply that setting to them.

## Polished afterwards
- A README, and the MIT license that `package.json` already named.
- `status` no longer tells the user to "see hermitcrab status", and `undo` names the day in the user's own time zone. Each had a test that failed first (`polish`).
- Output that is cut off, as with `| head`, no longer crashes the program (`polish`).
- Every CI step ran on a fresh clone, with a temporary folder outside any repository. So "no `.git` above a project" (R12) is tested now too.

## What a port does now
- Memory reaches Codex in your words. A fix is suggested only for instructions.
- Feedback stays with its project. `about-me` is sorted by project folder and memory file, and the block Codex always reads names those folders. It shrank to 546 bytes.
- A project with `CLAUDE.md` and no `AGENTS.md` gets `AGENTS.md` as a link. Undo removes it.
- The report names the skills and servers of plugins and of your Claude account that stay behind.

## Decided alone, riskiest first
- If the computer dies in the instant between making a link and noting it, the link stays, and the next run names it.
- Undo removes only the very link it made. If anything touched the link since, it's left alone and named.
- A disk that can't hold links is remembered like a "no". `check --again` asks again.
- For a link, the check after a port looks whether it leads to a file. It doesn't start Codex in your project, since that could run what the project's settings say.
- Two folders whose names differ only in signs (`web/app`, `web-app`) share one part in `about-me`, since Claude Code gives them one memory.
- With two computers, the order inside `about-me` is the first one's.
- Folder names of projects also stand in Hermitcrab's own folder on your computer, since undo needs them.
- Of several Claude accounts, the skills of the one updated last are listed.

## Locked tests changed
| Test | Clause | Why | Reviewer |
|---|---|---|---|
| `claude-code-to-codex/review-5`, slow lines | R15 | counts processor time, as you agreed | justified; it still catches slow code |
| `memory`, feedback of a project | R5 | the test forgot to make the folder | justified |
| `links`, helper `go` | R7 | `push` has no `--no-ai` | justified |
| `review-1`, a removed rule | first spec | `--yes` keeps it in the store | fits, judged from the log |
| `review-2`, four exit codes and `/tmp` | R7, R12 | a made-up Codex can't say what it loaded; `/tmp` itself counts as a repository here | fits, judged from the log |
| `review-2`, a link the user made | R10 | failed now and then; waits 20 ms | the reviewer's own proposal |

Four older tests still expected feedback to count everywhere, which R3 changed. They check today's rule since the test merge.

## Evidence
- **797 tests pass**, with 98.1% of lines covered. Requirement by requirement: `coverage.md`.
- **Your setup, dry run:** nothing changed, and none of the five problems.
- **A copy of it, full cycle:** the real Codex loaded 1 rule, 5 skills, 2 servers, 102 facts and every line of two projects' `CLAUDE.md`. 339 lines of memory arrived word for word. A second port changed nothing, undo left nothing, and no made-up key showed up anywhere. The copy is deleted.
- **Links on the shared disk**, where your projects are: made, looked at after a minute, undone.
- **Three fresh reviews**, one for each milestone; the third found nothing serious. What they found is fixed with a test, or named in `log.md` with the reason why not.

## Flags still open
- `src/connectors/claude-code/elsewhere.ts`: rewritten after the last review, so no second reader has seen it. It only reads and names things.
- `src/cli/compare.ts`, `standAt` and `hasLeft`: they decide where a fact stands in `about-me`. The last addition has one test and no second reader.
- `src/apply/apply.ts`, `putBack`: worth your eyes, since it deletes links in your projects.

## Not checked
A signed-in Codex reading your text (every try used `--no-ai`); undo from another node than the port; macOS and Windows; a real port.

## Changed outside the repository
Node 24.24.0 was added with nvm (your default is still 20). The Codex program under Node 20 went from 0.174.0 to 0.180.0. Codex itself wrote in `~/.codex/tmp`.

## For you to change upstream
- Blueprint, "From `~/.claude.json`, copy **only** `mcpServers`" and the table row "`~/.claude.json`, `mcpServers` only": add the folder names under `projects`.
- Design, below the table row "`CLAUDE.md`, `.claude/rules/` -> `~/.codex/AGENTS.md`": add a row "a project's `CLAUDE.md` -> a link `AGENTS.md` beside it".

## Test merge
Hieu, 2026-12-28: "ok, test merge now and move to main so i will public". All four features were waiting for theirs, and there was no main suite yet. So all four went into one, whose folders follow `src/`.

- **Nothing is dropped.** A script moved whole files and split the mixed ones block by block. Before and after: the same 168 blocks and helpers, word for word, with the same 1,587 assertions.
- **Rewritten:** four tests that expected feedback from a project to count everywhere: `test_r23_type_feedback` in `claude-code/memory`, and three cases of `test_r23_a_colon_in_the_description_keeps_the_type` in `claude-code/memory-more`. They now expect the project's scope (R3).
- **Titles** begin with the feature's name, since each spec counts its requirements from R1.
- **Helpers** stand in `test/helpers/`. Two have a new name: `projects` (was `setup`) and `failing-link` (was `failing`).
- **Checks:** every requirement that had a test still has it, since no block is gone. Tests: 797 before (793 passed, 4 failed as expected), 797 after, and all pass. Lines covered: 98.1%, the same 3,694 lines as in the last run before.
- The four `tests.lock` files are gone, since their folders are. There were no terms for a stale-term test.

| Was in `test/` | How | Is in `test/` |
|---|---|---|
| `chat-sync/claude-app` | split | `claude-app/message`, `chatgpt/whole-chats` |
| `chat-sync/costs` | moved | `chatgpt/costs` |
| `chat-sync/import` | moved | `chatgpt/import` |
| `chat-sync/reviewed` | split | `chatgpt/import-more`, `claude-app/arrived`, `chatgpt/whole-chats`, `claude-app/desktop` |
| `claude-code-to-codex/about` | moved | `codex/about` |
| `claude-code-to-codex/answers` | split | `guard/secretlint`, `claude-code/whole-files` |
| `claude-code-to-codex/apply` | moved | `apply/apply` |
| `claude-code-to-codex/chatgpt-foxpack` | moved | `chatgpt/foxpack` |
| `claude-code-to-codex/chatgpt` | moved | `chatgpt/export` |
| `claude-code-to-codex/cli-codes` | moved | `cli/exit-codes` |
| `claude-code-to-codex/cli-cut-off-more` | moved | `cli/cut-off-more` |
| `claude-code-to-codex/cli-cut-off` | moved | `cli/cut-off` |
| `claude-code-to-codex/cli-keys` | moved | `cli/keys` |
| `claude-code-to-codex/cli-more` | moved | `cli/push-more` |
| `claude-code-to-codex/cli-packed` | moved | `package/packed` |
| `claude-code-to-codex/cli-pull` | moved | `cli/pull` |
| `claude-code-to-codex/cli-push` | moved | `cli/push` |
| `claude-code-to-codex/codex-plan` | moved | `codex/plan` |
| `claude-code-to-codex/collect` | moved | `claude-code/collect` |
| `claude-code-to-codex/guard` | moved | `guard/keys` |
| `claude-code-to-codex/imports` | moved | `claude-code/imports` |
| `claude-code-to-codex/isolation` | moved | `bridge/isolation` |
| `claude-code-to-codex/keys` | moved | `claude-code/server-keys` |
| `claude-code-to-codex/losses` | moved | `codex/losses` |
| `claude-code-to-codex/machine` | moved | `machine/machine` |
| `claude-code-to-codex/match` | moved | `core/match` |
| `claude-code-to-codex/memory` | moved | `claude-code/memory` |
| `claude-code-to-codex/merge` | moved | `core/merge` |
| `claude-code-to-codex/package` | moved | `package/package` |
| `claude-code-to-codex/real-codex` | moved | `codex/real-codex` |
| `claude-code-to-codex/repeat` | moved | `codex/repeat` |
| `claude-code-to-codex/review-1` | split | `claude-code/server-keys-more`, `codex/plan-more`, `chatgpt/not-plain-text` |
| `claude-code-to-codex/review-2` | split | `stores/two-computers`, `apply/apply-more`, `core/match-more`, `codex/unread`, `machine/lock`, `guard/key-shapes` |
| `claude-code-to-codex/review-3` | split | `claude-code/own-output`, `codex/about-more`, `claude-code/memory-more`, `stores/one-fact-two-computers` |
| `claude-code-to-codex/review-4` | split | `guard/key-shapes-more`, `cli/memory-answers`, `cli/servers`, `cli/screen`, `cli/cut-off-recovery`, `cli/port-more` |
| `claude-code-to-codex/review-5` | split | `cli/servers`, `cli/memory-lines`, `cli/odd-input` |
| `claude-code-to-codex/servers` | moved | `codex/servers` |
| `claude-code-to-codex/store` | moved | `stores/store` |
| `real-setup/links` | moved | `codex/links` |
| `real-setup/memory` | split | `codex/fits-memory`, `codex/model-names`, `codex/about-projects` |
| `real-setup/polish` | split | `claude-code/plugins`, `cli/messages` |
| `real-setup/report` | moved | `claude-code/plugins` |
| `real-setup/review-1` | split | `codex/about-projects-more`, `codex/model-names`, `claude-code/memory-types` |
| `real-setup/review-2` | moved | `codex/links-more` |
| `real-setup/review-3` | split | `claude-code/memory-bullets`, `claude-code/projects`, `claude-code/plugins-more`, `codex/links-edges`, `codex/model-names` |
| `self-check/arrived` | moved | `codex/arrived` |
| `self-check/fits` | moved | `codex/fits` |
| `self-check/one-list` | moved | `cli/one-list` |
| `self-check/reviewed` | split | `cli/terminal`, `cli/fix-answers`, `claude-code/own-files`, `codex/arrived-more`, `codex/fits-more` |

## Next
The first real port, which is Hieu's to run.
