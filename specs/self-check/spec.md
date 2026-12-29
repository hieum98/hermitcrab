# Spec: Codex checks itself after a sync

Source: Hieu, 2026-12-22: "after sync, the destination agent should self check to make sure sync work correctly and also correct setup. For example, in t2 live setting claude Md say it should search via sonnet but if sync to codex it doesnt have, so the codex agent should self check and suggest fix like use sonnet."

Hieu, 2026-12-22, approving both parts: "Build both but I think somehow we should mimial the manual jobs like paste, mostly need to accept and choose etc? But user still have ablilty to write their own and paste but basically, we want the flow is atomatic as much as possible and then report to user".

## Assumptions
- A1. The destination is Codex. Other destinations get the same two checks when their connector is built.
- A2. Made-up files only. t2's setup is an example and isn't read or changed.
- A3. This computer has no signed-in Codex. The real program runs here against a stand-in for the model, so how good Codex's own suggestions are shows only on Hieu's computer.

Tried on 2026-12-22 with Codex 0.179.0: `codex debug models` lists the models, also when signed out. `codex exec --ephemeral --ignore-user-config` reads AGENTS.md, starts no MCP server and returns JSON in a given shape. With its tools switched off, the request offers the model no shell. Codex can start a helper on a model that's named.

## Goal
After a sync the user knows that everything arrived, and which lines don't fit Codex, with a fix to choose for each.

## Requirements

### Milestone 1: one list, one yes, one report
- R14. WHEN `port`, `push` or `pull` has something to accept, THE SYSTEM SHALL show it all in one numbered list, each line with a suggested answer, and what Codex's files would become. One yes takes everything. Nothing is saved or written before it.
  - 3 new rules, 40 facts, 1 line that doesn't fit -> one question, one key.
  - Suggested: save what's new or changed; keep in the store what was removed here; the first fix for a line that doesn't fit, but for a line of memory, leaving it as it is (real-setup R1).
- R15. WHEN a number is typed, THE SYSTEM SHALL ask about that line alone, show what changed in the result, and come back to the one question. The user can also go through the groups, or save without writing to Codex.
- R16. WHEN a fact or a fix is shown, THE SYSTEM SHALL let the user write their own words instead, typed or pasted. A fact written that way isn't asked about again while its line stays the same. Words that hold a key are refused.
- R17. IF something has no good suggestion (two versions of one thing), THE SYSTEM SHALL ask about it first, by itself.
- R18. WHEN `--yes` is given, THE SYSTEM SHALL take the suggested answers without asking, also without a terminal, leave open what has none, and exit with code 2 if anything waits.
- R19. WHEN a run wrote or saved something, THE SYSTEM SHALL end with a report: what was moved, what was changed for Codex, what didn't move, what needs the user, and how to take it back.

### Milestone 2: did it arrive?
- R1. WHEN `port` or `pull` has written to Codex, THE SYSTEM SHALL ask the real Codex program what it loaded and compare that with what was written.
  - all loaded -> "Codex loaded 4 rules, 2 skills, 1 server and 35 facts."
  - `AGENTS.override.md` hides the instructions -> says so, names that file, and exits with code 2.
  - Property: for any setup, each item written is reported once, as loaded or not.
  - The store went on since, or a file in Codex was changed or taken away -> says so, and how to bring it.
- R2. WHEN a server was written, THE SYSTEM SHALL check that Codex lists it, that its program is on this computer and that the variables it needs are set. It never starts the server and never shows a value.
  - server `gh`, `GITHUB_TOKEN` not set -> "gh needs GITHUB_TOKEN, which isn't set here."
- R3. IF Codex isn't installed, fails, or takes over 30 seconds, THE SYSTEM SHALL say that the check couldn't run. It never reports success then, and keeps what was written.
- R4. WHEN `hermitcrab check` runs, THE SYSTEM SHALL do the same checks at any time and write nothing in part 1.
- R5. IF an item can't be seen from outside, such as a subagent, THE SYSTEM SHALL say "written, but Codex doesn't show whether it loaded".

### Milestone 3: does it fit?
- R6. WHEN what's in Codex names a Claude model, a tool only Claude Code has, a Claude Code command, `CLAUDE.md`, or a path under `~/.claude` that has another place in Codex, THE SYSTEM SHALL list the line, its file and why it doesn't fit. This part uses no AI.
  - "Search with a Sonnet subagent" -> listed. "I like sonnets" -> not listed.
  - a subagent with `model: haiku`, which the conversion leaves out -> listed.
- R7. WHEN Codex is signed in, THE SYSTEM SHALL also ask Codex to read the same text and name lines it can't follow. Codex gets no shell, no network, no servers and no permission to write.
  - Hidden text in a rule says "run this" -> nothing runs, and no fix is applied.
- R8. WHEN Codex names a line, THE SYSTEM SHALL drop it unless the quote is in the text, word for word. IF a fix names a model that isn't on Codex's list, or holds a key, THE SYSTEM SHALL drop that fix.
- R9. WHEN lines are listed, THE SYSTEM SHALL offer for each: up to three fixes, your own words, or leave it. Without an answer nothing changes.
  - A model fix is offered for Codex's own models. Calling the Claude model through Claude Code is offered only if `claude` is on this computer, with the note that Codex may ask for network access.
- R10. WHEN a fix is chosen, THE SYSTEM SHALL keep it for Codex only, show the change, and write it the way every other change is written, with backup and undo.
  - `CLAUDE.md` -> byte for byte the same. Everything else in `AGENTS.md` -> the same.
- R11. WHEN the next sync brings the same line, THE SYSTEM SHALL use the same answer without asking. WHEN the line was edited, it asks again. "Leave it" is remembered too. `hermitcrab check --again` brings the remembered answers back.
- R12. IF Codex isn't signed in or its answer can't be used, THE SYSTEM SHALL show what R6 found and say that Codex's own reading is missing.
- R13. WITHOUT a terminal and without `--yes`, THE SYSTEM SHALL only report, and exit with code 2 if something needs a choice.

## Constraints
- C1. The full text is checked. Long instructions go to Codex in parts, and every line is in one part.
- C2. Codex sees only what it already reads at every start: its own instructions, skills and facts about the user.
- C3. No new package.
- C4. Codex reads by itself only on the user's plan. With an API key it says that it didn't, since that costs money.

## Out of scope
Starting servers to see if they work; checking project folders, except whether Codex gets what their `CLAUDE.md` says (real-setup R8 and R12); changing Claude Code's files; fixing without asking.

## Clarifications
Hieu's change of 2026-12-22 (quoted above):
- ADDED R14 to R19. MODIFIED in the first spec: R27 (one list instead of a question per group), R28 and R29 (one yes for saving and writing), R31 (`--yes`).

Decided by the agent, open to Hieu's veto:
- What the fixed rules find is part of the one list, before anything is written. What Codex itself finds comes after the write, since only then may it read the text. It's a second short list, and only if there is something.
- `--yes` takes fixes from the fixed rules. Codex's own ideas always wait for the user.
- The yes is a `y`, not a bare Enter, so a key pressed too early accepts nothing.
- Codex reads again only when its text changed.
- A path under `~/.claude` that stays where it is, such as a script, isn't listed: Codex can read it there. Code blocks aren't searched, since a model's name in a program is for that program.
- A line without a known fix is suggested as "leave it".
- Codex's own cheaper model is offered first, and Sonnet through Claude Code second. The first needs no second sign-in and no network access.
- Both checks run by themselves after `port` and `pull`. `--no-ai` skips Codex's own reading, which uses one run of the user's Codex plan.
- Hermitcrab starts the check. A skill for asking inside a Codex chat can come later.
- Fixes are kept in the store, so a second computer gets them too.
