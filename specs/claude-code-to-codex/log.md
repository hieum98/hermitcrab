# Log

## Before the freeze
- 2026-12-22: A first draft of this spec covered blueprint tasks 1 to 4 and followed the older SDD copy on GitHub. Hieu pointed to the newer one on Talapas. Redone as one feature of four milestones, because the newer rules plan one run per feature.
- 2026-12-22: Draft tests and stubs from that attempt are in `test/` and `src/`. They are not locked, and get rewritten against the approved spec.
- 2026-12-22: Ran Codex 0.179.0 without a sign-in in a made-up home. It listed both planned servers, showed the `AGENTS.md` text, and listed skills by name only.
- 2026-12-22 19:48 UTC: Hieu approved core.md and brief.md ("Start building"). The run starts here.
- M1. Decided: a key-looking value is found by name (`--api-key`, `?token=`), by known prefix, or by looking random. It errs on leaving a server out.
- M1. Decided: a link inside a skill that leads out of that skill is not followed, because it could pull a private file into the store. The skill's own folder may be a link.
- M1. Decided: `@openai/codex` is a development dependency, so the real program checks every plan. It never signs in and never calls a model.
- M1. Decided: the end mark of a section carries a hash of the section. If the user edits Hermitcrab's part, their edit stays and is reported.
- M1. Found: one rule with a broken header makes rulesync drop every rule, with only a console line. Fixed by rewriting each header before rulesync sees it, and by checking that every file staged comes back. Tests added first.
- M1. T1 to T3 share one snapshot: the reader was built in one piece.
- M1. Departure from the sketch, allowed by the brief's first fork: MCP servers are written for Codex by hand (`codex/servers.ts`). rulesync wrote key references Codex passes on literally, and SSE servers as if they were ordinary ones. It still converts rules, skills and subagents.
- M1. Decided: a description nobody wrote becomes the first paragraph of the skill or command, as Claude Code does.
- M1. Decided: `$1` in a command is put into words like `$ARGUMENTS`.

## Fresh review of milestone 1: 15 flags
F1 key shapes missed in server settings. F2 a read failure planned as a removal. F3 `codex mcp add` lands inside our part. F4 text that isn't UTF-8 altered. F5 linked files not noticed. F6 losses in the second conversion silent. F7 `paths` as plain text loses the rule. F8 skills in `~/.codex/skills` missed. F9 CRLF files get a second part. F10 package test uses the real npm folder. F11 a rule can arrive twice. F12 voice chats and broken chats dropped. F13 some user words changed. F14 small unreported losses. F15 narrow property tests, packages missing from the plan, stale-folder clean-up too broad.
Verdict on each: fixed as task T7, tests first, except the last part of F15: the clean-up only touches folders in the system's temporary folder that this user owns, start with `hermitcrab-` and are a day old. Kept, and listed for the packet.
- M1. T7 done: 42 tests added for the flags. Locked-test change: `package.test.ts` used the real home folder for npm, which the spec's constraint forbids ("every test sets its own home folder"). It now builds in a copy with a made-up home. The helper `REAL_HOME` went with it.
- M1. Decided: `unread` is optional in `Setup`, so the locked test for an empty home still holds.
- M1. Not checked: that Codex loads a subagent file. Its debugging command doesn't show subagents.

## Milestone 2
- Decided: both halves of the local store use snapshots, not only the personal one, because R20 asks that two saves from the same version both survive.
- Decided: facts are compared by their tidied text itself. No fingerprint is stored, since the text is in the record anyway.
- Decided: when two latest snapshots changed the same file differently, the newer stands and both come back as a clash for the user to settle. Reading can't ask.
- Decided: a lock from another computer (a shared home folder) is never taken over, because its process can't be checked from here.
- Locked-test change, minutes after locking: `merge.test.ts`, the mirror property. Its table of kinds left out "differs" (both sides new and different), which the design's table has as "ask". The entry was added; nothing was loosened. A type error in the same test was fixed.
- Found: in this version of fast-check, `fc.assert` must be awaited. One test wasn't, and would have passed without checking. Fixed before locking.

## Fresh review of milestone 2: 15 flags
G1 fact edits lost when two computers save. G2 a personal fact can return to the general half. G3 undo stuck by a missing folder or damaged backup. G4 the spec's own "I prefer tabs" example not matched. G5 more unreadable files planned as removals. G6 losing the right to run never applied. G7 a damaged content file kept on a new save. G8 small damage in a snapshot unnoticed. G9 the lock can be held twice. G10 an edit during writing lost. G11 a link to a missing file replaced. G12 "gone" facts wrong both ways. G13 three latest snapshots joined on the wrong base. G14 an empty plan counts as a run. G15 four more key shapes.
Verdict: all fixed as task T13, tests first. The reviewer also reported that `npx` made npm check its own version online once; nothing of the project was sent.
- M2. T13 done: 24 tests added. Decided along the way: a short text with one word swapped ("Works at A", "Works at B") is shown as a pair, because R18 says both should show. A backup that's damaged is skipped and named, so the rest can still be undone.
- M2. The reviewer's G9 note stands in part: a dead run's process number can be reused by another program. The message now names the lock file to delete.

## Milestone 3
- Decided: Claude Code's own notes often have a **Why:** and a **How to apply:** paragraph after the first one. A paragraph that starts with such a bold label stays with the one before it, so the reason isn't cut from the rule.
- Decided: headings in memory files aren't facts and aren't kept.
- Decided: in the block, only instructions and preferences that hold for every project. Everything else goes in the skill.
- Decided: if the user has their own skill called about-me, Hermitcrab's is called about-the-user.
- M3. One new test passes against the stubs: "a short file is not reported" (R25). It is the other half of the test above it, which failed.
- M3. Found: R25 says Codex cuts `AGENTS.md` at 32 KiB. That's wrong for the file in the home folder. The real program loaded 36 KB whole, and its source says the limit applies only to project files, with a warning above it. The requirement is met as "say so before writing", with true words. The wrong half of the sentence in spec.md is for Hieu to change, and goes in the packet.
- Locked-test change: `about.test.ts`, R25. It asserted that the real Codex cuts the file, which no code of ours can make true. It now asserts that Codex reads it whole.
- Locked-test change: `memory.test.ts`, the key test. It searched for "madeup", which also stands in the name of the test's own temporary folder. It now searches for the key itself.

## Fresh review of milestone 3: 12 flags
H1 linking Claude's folders to Codex's copies plans their deletion. H2 personal facts come back as setup by three more routes. H3 facts lost when Codex's files link to Claude's. H4 splitting a list from its heading can turn "never do these" around. H5 a colon in a description loses a memory's type. H6 more key shapes in prose. H7 unreadable memory taken for deleted. H8 some fact edits still lost when two computers save. H9 project names merge. H10 skipped memory files not listed. H11 the 4 KB limit broken by Windows line ends. H12 three tests check too little.
Verdict: all fixed as task T17, tests first. For H4: a fact now carries the heading it stood under, in a field of its own, and a list stays with a lead-in line that ends in a colon. That adds to R23 ("each bullet into one fact") without changing a bullet's text; it's listed for the packet.
- M3. T17 done: 33 tests added, 25 of them seen failing first. The other 8 are the counterparts that must keep passing (ordinary sentences aren't keys, edits still go through).

## Milestone 4
- M4. Tests written first: 46, all failing against a stub. The keyboard is made up in most of them. Four run the real program, two of those in a real terminal.
- Decided: something kept "only in the store" is remembered, so it's asked once.
- Decided: a fact counts as removed only if this computer read its file at an earlier push. Otherwise a second computer would see every fact as removed.
- Decided: a file or skill that holds something like a key is held back whole and named with its line. What's held back isn't taken for removed. A key in a name (a file, a server, a project) stops the save with exit code 3, since leaving it out would leave the user guessing what was meant.
- Decided: `push`, `pull` and `port` stop when `CLAUDE_CONFIG_DIR` or `CODEX_HOME` point to another folder, because this version only knows the usual ones.
- Decided: `undo` shows the files and asks, like `pull`. Without a terminal it only reports.
- Decided: no `settings.json` yet. Nothing in this feature can be set.
- Locked-test change: `cli-codes.test.ts`, the helper `inTerminal` now starts the program with `exec`. Without it a shell stands between the terminal and the program, and after Ctrl-C that shell reports 130, whatever exit code the program gives. The assertion (exit code 2) stays.
- Found by that test: an Enter right after Ctrl-C was taken as an answer. Fixed.
- Found by a test: removing a skill left its empty folder in Codex. `apply` now removes folders it emptied, down to the skill's own.
- Found by the cut-off test: facts of the same day stood in a random order in `AGENTS.md`, since only their random id settled it. They now keep the order of the user's own files.
- Decided: a fact that was edited here and in the store is asked about, like a file. A fact edited only in the store isn't set back by the old line in Claude Code's file.
- Known limits: a file wrongly taken for one with a key can't be let through yet. Backups in `runs/` are kept for good.
- Checked: a port was killed before each of its writes to the home folder. Each time the next run ended with the same files and the same store as an undisturbed one.

## Fresh review of milestone 4: 17 flags
I1 keys in more shapes got through. I2 ordinary text and folder names taken for keys. I3 "only the saved one" could delete that fact. I4 an answer was asked again as "removed". I5 a removed or held-back server left the store by "save all". I6 a line could hide from the preview. I7 an undo that's cut off wasn't finished. I8 one text for all and for a project gave false questions. I9 going back to an earlier text vanished. I10 moved facts kept their old place. I11 files changed after a cut-off weren't named. I12 `status` skipped Codex with only memory saved. I13 the screen showed too little. I14 a name could imitate Hermitcrab's lines. I15 one fact added on two computers became two. I16 smaller ones. I17 weak tests.
Verdict: all fixed as task T22: 64 tests, of which 53 were seen failing first; the others are counterparts that must keep passing.
- Locked-test changes, checked by the reviewer: `exec` holds (ran both ways), `memory.test.ts` holds, `about.test.ts` holds (passes against the real Codex; the claim about Codex's source wasn't checked by the reviewer).
- Decided for I2: the user can put `hermitcrab:not-a-key` on a line to let it through. Keys of a well-known shape stay held back all the same.
- Decided for I5: servers are compared one by one, though they stay one file in the store.
- Decided for I10: where a fact stands on this computer is kept in `state.json`, not in the store.
- Decided for D7: while choosing one by one, a new fact can be made to count for every project or only for one.
- Measured: looking for keys over 5,511 Markdown, shell and Python files of open source projects held back 84 (1.5%). Nearly all are test files with made-up keys. Two kinds of false alarm found there were fixed.
- The same issue came back three times: F1, H6 and I1 each found key shapes my own rules missed. Under the SDD rules that is a question for Hieu, not one to settle alone: keep our own rules, or put an established scanner's rules underneath. It's in the packet. The known cases are fixed meanwhile.

## Second fresh review, of the fixes for I1 to I17: 13 flags
J1 a broken `~/.claude.json` counted every server as removed. J2 the same line in a second project was never saved. J3, J4, J6 replaced texts came back or were called removed. J5 a question about a fact that was edited in the same run. J7 a held-back line that moved was called removed. J8 two computers adding a server clashed. J9 the not-a-key mark didn't work at the top of a file. J10 answers weren't cleaned before showing. J11 a slow pattern. J12 one text from two projects became two facts. J13 `undo` after a cut-off undo went on to the run before.
Verdict: all fixed as task T23: 26 tests, 23 seen failing first. J2 to J7 had one cause: decisions were tied to texts. `state.json` now keeps every line of memory with what the user decided about it, so an unchanged line never asks again.
- Found on the way: a snapshot's check sum depended on the order of a fact's fields. Fixed; the locked store tests cover it.
- Locked-test change, minutes after locking: `review-5.test.ts`, the random test. Its made-up user answered "never ask again" to questions that don't offer it, and a skipped answer wasn't counted as skipped. The assertions stay. No reviewer has checked this one.
- Checked with the reviewer's own random test: 360 homes with memory and 24 whole homes, six rounds each. The failures it found before are gone. Four remarks are left, all as designed: a fact the user moved to one project stays there when edited, and a replaced text is offered again once its replacement is gone.

## Hieu's answers to the review, 2026-12-22
Hieu: "Questions: as your rec but shouldn't cut the agent.md or Claude.md we should read all. [...] Commit it."
- T24 committed first, on this computer only: one commit per task.
- T25. `@secretlint/core` 14.1.0, which holds the rules itself; the old preset package is deprecated. 14.1.0 and not 15.1.0, since that one is two days old. Its rules run besides ours, never instead. Left out: the rule that lets a comment switch the others off. Over 5,520 files of open source projects it added no false alarm, once examples like `glpat-xxxx` were let through.
- T26. A file named inside a sentence now follows at the end, under a line that names it. A name inside an example set in by four spaces stays a name. Checked with a 200 KB `AGENTS.md` in the real Codex 0.179.0: every line is loaded, and the project's own file too.
- Locked tests changed, both because the spec changed: `imports.test.ts` (R5, the file named inside a sentence) and `package.test.ts` (Secretlint allowed in `guard`). 12 new tests in `answers.test.ts`, 10 seen failing first.
- No reviewer has looked at T25 and T26.
