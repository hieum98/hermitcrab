# Log: what the first real setup showed

- 2026-12-28 Handoff. Node 24.24 under nvm, Codex 0.179.0. 698 of 699 tests passed, one failed on a busy login node (R15).
- Nobody has a store yet, so there is no step that moves old scopes over: feedback saved as "every project" before R3 would show up as changed.
- `planCodex` looks up the project folders itself, so the plan and `check` can't disagree.
- Folder names also stand in Hermitcrab's own folder on this computer (`written.json`, the undo list, `refused.json`), since undo needs them. R13 names only the personal half and Codex. For the packet.
- Locked test changed: `memory`, `test_r3_feedback_stays_with_its_project...` expected the folder's path as a heading, but never made that folder. R5 says such a project keeps its plain name. The test now makes the folder.
- Marked as expected to fail, because R3 changes what they check: `claude-code-to-codex/memory` `test_r23_type_feedback` (taken out of its table for that) and `claude-code-to-codex/review-3` `test_r23_a_colon_in_the_description_keeps_the_type_*` (3). Their lock was renewed. For the test merge.
- The suite runs from a copy in the login node's `/tmp`, since starting programs from the shared disk is slow. Same tests, one run with 16 workers.

### Review of milestone 1
Fixed, each with a test in `review-1` that failed first:
1. High. After an edit, reasons stood under the wrong rule. A fact now moves along with its line, and a "**Why:**" paragraph is part of the rule above it.
2. High. A second port could write again. Codex now gets exactly what the store holds.
3. High. `~/home`, dot folders and folders that are gone lent their name to others. Every name is now its own, and one that isn't sure keeps the plain name.
4. Medium. Backticks in code spans with two backticks, in curly and single quotes, and next to a replaced tool name.
5. Medium. Look-alike folders were missing from the block. Both are named now, since Claude Code gives them one memory.
6. Medium. A project listed by a link's name counts as one with its real folder.
7. Medium. A damaged `~/.claude.json` rewrote the headings. What was written about the user now stays, and the report says so.
8. Medium. A reason that stands twice was dropped once.
9, 10, 11, 12. Low. A very long folder name is counted; keys that only Secretlint knows are found in folder names; odd signs in names are taken out; memory under a link's name for the home folder is found.
Tests the reviewer missed are in `review-1` too: order across days, the home folder as a project, own folders, the type after a colon.
Not changed:
- Two computers with different home folders can each have a project `web-app` that is really another folder (`web/app`). The store knows projects by the short name only, so they share one part. Telling them apart would need the real path in the store, which R13 rules out.
- 13. A link `[[x]]` means the `name:` of a note, not its file. On Hieu's setup the two are the same in all 39 notes that have a name, so the file's name stays the heading.
- Locked test changed, `review-1`: it expected a removed rule to vanish with `--yes`. The first spec keeps it (suggested answer "keep in the store").

## Milestone 2
- Locked test changed: the helper `go` in `links` gave `--no-ai` to `push`, which doesn't have that option, so `test_r7_pull_offers_it_too...` never pushed.
- The arrival check doesn't start Codex in a project, since that could run what a project's own settings say. It checks that the link leads to a file, and says "Written, but Codex doesn't show whether it loaded". A test does start the real Codex in a made-up project.
- A disk that can't hold links is remembered like a "no", so it isn't tried at every run. `check --again` brings it back.
- Codex's limit for a project's file, measured with 0.179.0: 32,768 bytes, and the rest is dropped without a word.
- The files that a project's `CLAUDE.md` pulls in are named in the report, not copied: the link leads to the user's own file, which nobody changes.

### Review of milestone 2
Fixed, each with a test in `review-2` that failed first:
1, 5. High. A project that became read-only, closed or renamed blocked undo, or undo said "Done" and forgot the link. Now the rest is undone and the link is named.
2. High. One `CLAUDE.md` that can't be read stopped every command. It's listed now.
3. High. When no link could be made, the report advised an undo that would have taken back an earlier run.
4. High. A link the user made could be removed. A run now records which link it made and removes only that one. If the computer dies between making a link and recording it, the link stays and is named.
6. Medium. `check --again` works also when nothing was ever written to Codex.
7. Medium. A full disk in one project took back the whole port. Now that link is tried again at the next run.
8. Medium. Settings folders that are links into a project: no link is offered where Codex's or Claude Code's own files end up.
9. Medium. `pull` with an empty store offers the links too.
10. Medium. Codex's 32 KB count for all files from the folder with `.git` down to the project. The report adds them up now.
11 to 17. Low. A broken `AGENTS.override.md` is reported; a link into a closed folder isn't called dead; a project that changed after the list gives the usual message; a deleted link isn't offered again after an undo; the user's own link isn't called "written"; a note about a file goes away with its link; one name for a home behind a link; a folder with a backtick gets its link, and other odd names are counted in the report.
- From 16: the report's last line now says "left here or not the same in Codex", since it counts notes about files that did arrive too.
- Locked tests changed, `review-2`, before the code passed them: four expected exit code 0 where a made-up Codex can't say what it loaded (2 is right), and one forgot that `/tmp` itself can be a repository.

## Milestone 3
- Locked test changed: `claude-code-to-codex/review-5` `test_r32_odd_lines_do_not_take_long` counts processor time (R15, with Hieu's answer of 2026-12-28).
- `skillOverrides` is applied to skills from the Claude account only. Claude Code doesn't apply it to a plugin's skills: on Hieu's computer one plugin's 7 skills are "off" there and are still offered in a session. So a plugin that's on is listed with all its skills.
- Of several account folders in `skills/synced`, the one updated last is listed. Which account is signed in stands in `~/.claude.json`, and R13 keeps that closed.
- The clauses that spec.md lists as MODIFIED are updated in the two earlier specs, and one invariant in the first plan. Upstream documents that still say something else, for Hieu to change: blueprint, "From `~/.claude.json`, copy only `mcpServers`" and the table row below it (folder names of projects too); design, the table with `CLAUDE.md` -> `~/.codex/AGENTS.md` (a project's `CLAUDE.md` -> a link beside it).
- Found by the package run: a plugin named without a shop (`x`, only in a test) got a line of its own, which broke `claude-code-to-codex/review-1` `test_r11_other_settings...`. A plugin's id always has the form `name@shop`, so only those count.
- Found by the cycle on the copy: with a saved line fix, a second port said "the same memory, in another order" and saved once more. Test in `review-1`, then fixed.
- The first package run was void: the script left a `package.json` in the tests' temporary folder, and Node then read the made-up programs as modules. Each step now installs from the lock file in a clean copy.
- The copy for R18 holds the user's setup, memory and plugins, made-up values for every key, and two projects with their `CLAUDE.md` (one is itself a link). Its `~/.claude.json` names only those two, so no real project can be reached. It was deleted after each try.
- Packages, one at a time, each with every test: tsdown 0.23.13, Codex 0.180.0, Secretlint 15.5.0 and rulesync 57.0.0 all pass as they are. Kept: tsdown 0.23.13 and Codex 0.180.0, which aren't part of the program, and Secretlint 15.1.0. Not kept: Secretlint 15.5.0 and rulesync 57.0.0, because both came out on the day of the run (13:00 and 17:42 UTC), and they read the whole setup before keys are taken out. Every rulesync after 53.1.0 is at most four days old. This differs from D4, so it's for the packet.
- Secretlint 15.1.0 has the same 40 rules as 14.1.0 and flags the same one line in 893 ordinary files.
- Codex 0.180.0 reads links as before, and the limit is still 32,768 bytes for all files from the folder with `.git` down. The Codex program under Node 20 was updated from 0.179.0 to 0.180.0 as planned.

### Review of milestone 3
No High findings. Fixed, each with a test in `review-3` that failed first:
1. Medium. Two bold rules after a list became part of its last bullet. After a bullet only a label with a colon ("**Why:**") belongs to it now. A short rule with a long reason stays a rule, and isn't filed as a note.
2. Medium. A plugin's `plugin.json` can point to other files and folders, its commands can stand in subfolders, and the list of installed plugins can have an older form. All of them are read now, as long as they stay inside the plugin. What can't be read is said.
3. Medium. With a skill of the user's own named `synced`, the account's skills came along as its files. They stay behind and are listed now.
4. Low. An undo that was cut off forgot that the user had deleted a link before it, so the link was offered again.
5. Low. A line that left one file and came back in another kept its old place.
6. Low. Long lines with many code spans or quotes took minutes. The line is now gone over once.
7. Low. When the folders above a project already use up Codex's 32 KB, the report says that Codex gets nothing of the file.
8. Low. In the report: hidden broken links in `skills/` are skipped silently, names that Secretlint takes for a key are left out, a stray file or a damaged manifest in `synced` hides nothing, a date as text counts.
- The message after a cut-off run now also names links that "were only just made": if the computer dies between making a link and recording it, that link stays and is named.
- Links on GPFS, where the projects are: made in a temporary folder there, looked at after a minute, undone. The mark (inode and change time to the nanosecond) stayed the same. Another node wasn't tried, since that needs a Slurm job.
- Locked test changed, `review-2` `test_r10_a_link_the_user_made_stays`: it made a link again within one step of the disk's clock, and failed now and then. It waits 20 ms.
Not changed:
- A second computer with another home path doesn't put the facts in its own files' order. The first computer's order stays.
- When a plugin is installed in several versions, the names of all of them are listed.
- "No `.git` above a project" can't be tested here: somebody's empty `/tmp/.git` makes every folder in `/tmp` part of a repository.
- Added after the review, for a gap the reviewer found by breaking the code: a folder whose name can't be shown still counts as a look-alike. The code already did that.

### The end of the run
- Dry run on the real setup and full cycle on a copy, on the final code: in `coverage.md`.
- V13 and V14 share the last snapshot, since V13 changed no file but these pages.

## Hieu's answers to the review, 2026-12-28
Hieu: "YEs, as your recs, polish all and commit into main then I will public".
- The eleven snapshots became commits on `sdd/real-setup`. The polish is one more commit, and `main` starts there.
- R14 and D4 are changed in spec.md, under Clarifications.
- Two small flaws came up while a sample run was made for the README: `status` pointed to itself, and `undo` gave the day in UTC. Test in `polish`, seen failing, locked, fixed.
- Following the README on a fresh clone showed that output cut off by `| head` crashed the program with a stack trace. The run now goes on to its end. Test in `polish`, first with a wrong exit code in it, corrected before the lock was final.
- "No `.git` above a project" was tested after all, on a fresh clone with its temporary folder in `/dev/shm`.
- `package.json` keeps `"private": true` and version 0.0.0. That blocks only `npm publish`, which the blueprint plans for version 0.1.0.
- The test merge waits for Hieu, since the rules ask for going through it together.

## Test merge, 2026-12-28
Hieu: "ok, test merge now and move to main so i will public". Taken as the go-ahead for the merge and for the commit on `main`, without going through it item by item first. That's why nothing is dropped, and why every move stands in review.md, "Test merge". The names of test files in this log are the ones from before.
