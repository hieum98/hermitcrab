# Coverage: what the first real setup showed

| Requirement | Tests in `test/real-setup` | Result |
|---|---|---|
| R1 | `memory`: word for word with `--yes`, a fix can still be picked, property over random lines | pass |
| R2 | `memory`: seven lines in quotes, code and plain text, property over code spans. `review-1`: eleven more kinds of quotes and spans. `review-3`: very long lines | pass |
| R3 | `memory`: by type, in the home folder, and what reaches Codex. `review-1`: the type after a colon in the description | pass |
| R4 | `memory`: a home behind a link. `review-1`: the other way round | pass |
| R5 | `memory`: folder, file and order; two folders that look alike; a second port. `review-1`: rules put in front, taken out, moved, renamed; the same reason twice; `~/home`, dot folders, folders that are gone, links; a damaged `~/.claude.json`. `review-3`: bold rules after a list, a long reason, a line that comes back in another file, a fact from two projects | pass |
| R6 | `memory`: the sentence, no facts of a project, 120 folders within the limit. `review-1`: look-alikes, a very long name | pass |
| R7 | `links`: one yes and the real Codex loads the text, inside and outside the home folder; 96 kinds of projects keep what they have; `pull`, and a home with nothing else; two names for one folder. `review-2`: an empty store, a backtick, a home behind a link, a project that changes meanwhile | pass |
| R8 | `links`: a broken link is reported and left; `check` names a link whose file is gone. `review-2`: a broken override, a closed folder, the user's own link | pass |
| R9 | `links`: nine plans that name another place are refused, a taken place too. `review-2`: settings folders that are projects. `review-3`: a file that appears at the very moment stays | pass |
| R10 | `links`: undo, also when something else stands there; `port` and `undo` cut off at every write. `review-2`: folders closed, read-only or renamed; the user's own link | pass |
| R11 | `links`: no second question; turned down, deleted, later, `--again`; saving only. `review-2`: "no" remembers nothing, an old "no" outlives later runs. `review-3`: an undo that was cut off | pass |
| R12 | `links`: 32 KB, `@path` lines, a closed folder, a disk without links. `review-2`: an unreadable file, a full disk, folders above. `review-3`: an override above, nothing left for the project | pass |
| R13 | `links`: planted account data, a key and line breaks in folder names, nothing in the store. `review-1`: a key only Secretlint knows, odd signs | pass |
| R14 | `report`: a plugin with 7 skills and a server, one that's off or can't be read, servers in its own file; the account used last, a skill of the user's own called `synced`, dot folders. `review-3`: every shape of a plugin and of the account folder, names that look like keys, broken links | pass |
| R15 | `claude-code-to-codex/review-5`: processor time, still 5 seconds | pass |
| R16 | The whole suite with each new version, one after the other | see below |
| R17 | Tried by hand on the real setup, with fingerprints before and after | see below |
| R18 | Tried by hand on a copy: port, check, second port, undo | see below |

## R16: packages, one at a time (2026-12-28)
Each step ran every test from a clean install.

| Package | From | Tried | Tests | Now |
|---|---|---|---|---|
| tsdown (build only) | 0.23.11 | 0.23.13 | all pass | 0.23.13 |
| Codex (tests only) | 0.179.0 | 0.180.0 | all pass | 0.180.0 |
| Secretlint | 14.1.0 | 15.5.0 | all pass | 15.1.0 |
| rulesync | 53.1.0 | 57.0.0 | all pass | 53.1.0 |

Secretlint 15.5.0 and rulesync 57.0.0 came out hours before the run, so they weren't kept (log.md, milestone 3). `npm audit` finds nothing, and the program still brings 44 packages.

## R17: the dry run on the real setup
Input: Hieu's setup as it is, `port --from claude-code --to codex --dry-run`, with fingerprints of the setup and of every project before and after.

| Problem in the first dry run | Now |
|---|---|
| 1. A note about a Claude model would have been rewritten | All six memory lines that name Claude things: "leave it as it is" |
| 2. Feedback from one project was marked "for every project" and filled the block | It's marked "only in" its project. The block has 546 bytes (measured in R18) |
| 3. Rules pointed to `AGENTS.md` files that aren't there | A link is offered in each of the three projects without one |
| 4. The report called the account's skills unused and left out the plugin's | One line for the plugin (7 skills, 2 servers) and one for the account (3 skills) |
| 5. Broken quoting, `[[links]]` that lead nowhere, reasons cut off from their rule | The bare model name in code, every `[[link]]` with a heading, each reason with its rule (R18 below, and the tests of R2 and R5) |

Nothing changed in the setup or in a project, apart from Codex's own `~/.codex/tmp`. Nothing was saved. The exit code was 2, which means that the user has something to decide.

## R18: the full cycle on a throwaway copy
Input: the setup with its memory and plugins, made-up keys, two projects copied. Always `--no-ai`.

| Step | Result |
|---|---|
| port | exit 0. The real Codex loaded 1 rule, 5 skills, 2 servers and 102 facts. Two links |
| Codex in each project | 97 of 97 and 71 of 71 lines of `CLAUDE.md` loaded, and the block names `about-me` for both |
| Memory | 339 lines, each word for word, every file in its order, no `[[link]]` without its heading |
| check | exit 0 |
| Second port | "nothing has changed", and no file changed |
| undo | Nothing left, nothing changed |
| Made-up keys | In no file written and in no message |

The copy was deleted.

## Code coverage
98.2% of lines, 96.4% of statements, 89.9% of branches, 95.7% of functions. 789 tests pass and 4 fail as expected (R3), of which 92 pass in `test/real-setup`.

## Spec, core idea and plan against the code
- One departure from the letter of the spec: R14 says that skills switched off in `skillOverrides` aren't listed. For a plugin's skills they are, since Claude Code doesn't apply that setting to them.
- D4 named Secretlint 15.5.0 and rulesync 57.0.0 (R16 above).
- Folder names of projects also stand in Hermitcrab's own folder on the computer, since undo needs them. R13 names only the personal half and Codex.
- "No `.git` above a project" (R12) can't be tested on this login node.
