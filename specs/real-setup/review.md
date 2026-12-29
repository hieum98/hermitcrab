# Review: what the first real setup showed

**Status.** All three milestones are built, and all 18 requirements are done. The run ended because no work is left. The five problems of the first dry run are gone. Nothing is committed, and nothing was written to your setup or your projects.

## Questions
1. **Commit?** Ten commits and one for this page, on a new branch `sdd/real-setup`, on this computer only (the list is below). Recommended: yes.
2. **rulesync 57.0.0 and Secretlint 15.5.0: now or later?** Both pass every test, but both came out on the day of the run, and both read your whole setup before keys are taken out. Recommended: later, once they've been out for a week. Until then rulesync stays at 53.1.0 and Secretlint at 15.1.0. Taking them now changes two version numbers and no code.
3. **May R14 say this?** "Skills switched off in `skillOverrides` aren't listed" gets the addition "a plugin's skills are listed anyway". Claude Code doesn't apply that setting to them: your seven research-desk skills are "off" there, and sessions still offer them. Recommended: yes. If no, the report wouldn't mention those seven.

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

**Expected to fail, because of R3:** `claude-code-to-codex/memory` `test_r23_type_feedback`, and three cases of `claude-code-to-codex/review-3` `test_r23_a_colon_in_the_description_keeps_the_type`. All four expect feedback to count everywhere. Reviewer: justified.

## Evidence
- **789 tests pass** and 4 fail as expected, with 98.2% of lines covered. Requirement by requirement: `coverage.md`.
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
- `papers/START-HERE.md` and `program/hermitcrab-try.tgz` still describe and hold the version before this one.

## Commits asked for
Branch `sdd/real-setup`, from `sdd/claude-code-to-codex`:

| Snapshot | Message |
|---|---|
| d829ca1 | Real setup 1: spec, core idea, and tests for memory |
| 5efc674 | Real setup 1: memory keeps its words, its project and its order |
| b0340e4 | Real setup 1: fixes for the fresh review |
| 55972ce | Real setup 2: tests for a link in each project |
| e0f19b3 | Real setup 2: a project's CLAUDE.md reaches Codex through a link |
| b100613 | Real setup 2: fixes for the fresh review |
| 2cd4c6d | Real setup 3: tests for the report and for slow lines |
| 72528fb | Real setup 3: what plugins and the Claude account bring is named |
| d2bb1dc | Real setup 3: newer tsdown, Codex and Secretlint |
| 20a0f7b | Real setup 3: fixes for the fresh review |
| this one | Real setup: dry run, full cycle, coverage and the review page |

## Next
1. Your answers, then the commits.
2. The test merge: the feature's tests move into the main suite, and we go through the plan together.
3. The real port, whenever you like. It's yours to run:
   ```
   cd /gpfs/projects/uonlp/hieum/hermitcrab/code
   export PATH=$HOME/.nvm/versions/node/v24.24.0/bin:$PATH
   npm run build
   node dist/cli/main.js port --from claude-code --to codex
   ```
   It shows one list first and asks once. Three of your projects would get a new, uncommitted `AGENTS.md`. The Hugging Face server needs `HF_MCP_SERVER_AUTHORIZATION` in the shell that starts Codex, which isn't set now. If you're signed in to Codex, it also reads the converted text; `--no-ai` turns that off.
