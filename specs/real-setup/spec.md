# Spec: what the first real setup showed

Source: Hieu, 2026-12-28: "Let test and dry run for hermitcrab. Let process with sdd", "We can update dependency", and the answers under Clarifications. Based on that day's test run and dry run on Hieu's setup on Talapas (Node 24.24, Codex 0.179.0).

## Assumptions
- A1. Hieu's setup is only read: by `--dry-run`, and to make a throwaway copy with dummy keys. The first real port is Hieu's to run.
- A2. Tests use made-up files. No text from the real setup goes into a test, spec or log.
- A3. `~/.codex/tmp` is Codex's own scratch folder. Codex changes it whenever it starts, so it doesn't count as written by Hermitcrab.
- A4. A project is a folder that `~/.claude.json` lists under `projects` and that still exists. The home folder isn't one. Two names for one folder count once.
- A5. Codex 0.179.0, tried that day: it reads `AGENTS.md` through a link; it doesn't fill in `@path` lines; it cuts a project's `AGENTS.md` that is too long (one of 60 KB lost its end).

## Goal
What Hieu's dry run offers can be accepted with one yes: no note is falsified, one project's memory stays with that project, Codex finds each project's instructions, and the report says truthfully what stays behind.

## Requirements

### Milestone 1: memory keeps its meaning
- R1. WHEN a line of memory names something only Claude Code has, THE SYSTEM SHALL list it with "leave it as it is" as the suggested answer. The other fixes can still be picked.
  - "A world model steers Claude Sonnet 4.5" with `--yes` -> Codex gets these words. The same line in `CLAUDE.md`, a rule or a skill -> a fix is suggested, as before.
  - Property: with only suggested answers, every line of memory reaches Codex in the user's words.
- R2. WHEN a model's name is replaced inside quotes or a code span, THE SYSTEM SHALL put in the bare name.
  - `` `model: "sonnet"` `` -> `` `model: "gpt-6-luna"` ``; "use Sonnet" -> "use `gpt-6-luna`". Property: the number of backticks inside an existing code span stays the same.
- R3. WHEN memory of type `feedback` is collected from a project, THE SYSTEM SHALL give it that project's scope. Type `user`, and `feedback` from the home folder's own memory, count everywhere.
  - feedback in project `app` -> only in `about-me`, under `app`; the block in `AGENTS.md` doesn't hold it.
- R4. WHEN the home folder is reached through a link, THE SYSTEM SHALL still know its memory as the home folder's.
  - home `/home/me` that links to `/gpfs/home/me`, memory in `-gpfs-home-me` -> `home`, not `/gpfs-home-me`.
- R5. WHEN a project's facts are written to `about-me`, THE SYSTEM SHALL head them with the project's real folder, and group them by memory file under that file's name, in the file's order.
  - "[[data-rules]]" -> a heading `data-rules` stands in the same project's part. A "**Why:**" paragraph -> right after the rule it stood under.
  - A folder that no longer exists -> the name made from the memory folder, as now.
- R6. WHILE `about-me` holds facts of projects, THE SYSTEM SHALL name their folders in the block in `AGENTS.md` and say to open `about-me` first when working in one. The block stays within 4,096 bytes; folders that don't fit are counted, not cut.

### Milestone 2: each project's instructions reach Codex
- R7. WHEN `port` or `pull` to Codex finds a project with a `CLAUDE.md` (or `.claude/CLAUDE.md`) and no `AGENTS.md`, THE SYSTEM SHALL offer to create `AGENTS.md` there, as a relative link to that file. It's part of the one list and the one yes, and shows the full path.
  - `app/CLAUDE.md` -> `app/AGENTS.md -> CLAUDE.md`, and the real Codex started in `app` loads the text.
  - `CLAUDE.md` is itself a link -> works the same. Both files exist -> `CLAUDE.md` in the project's top folder is used.
  - Property: no existing file in a project is changed, moved or removed.
- R8. IF `AGENTS.md` or `AGENTS.override.md` is there, also as a broken link, THE SYSTEM SHALL leave the project alone. A broken link is reported.
- R9. THE SYSTEM SHALL write in a project only this one link. Any other path outside the home folder -> refused, as before.
- R10. WHEN the user runs undo, THE SYSTEM SHALL remove the links that run made. IF something else stands there by now, it's left alone and named. A run cut off at any write -> the next run finishes or undoes it (R33 of the first spec).
- R11. WHEN nothing changed since, THE SYSTEM SHALL offer nothing for that project again. A link the user turned down or deleted -> not offered again, except with `check --again`.
- R12. IF a project's file is over 32 KiB, has `@path` lines, or the folder can't be written or can't hold links, THE SYSTEM SHALL say so and what it means for Codex. In the last two cases it makes no link there and goes on with the rest.
- R13. WHEN `~/.claude.json` is read, THE SYSTEM SHALL pass on `mcpServers` and the folder names under `projects`, and nothing else. Folder names go only into the personal half and to Codex.

### Milestone 3: a truthful report, newer packages, the real try
- R14. WHEN skills or servers come from a plugin that's switched on, or from the user's Claude account (`skills/synced`), THE SYSTEM SHALL list them by name as not moved, and why. Skills switched off in `skillOverrides` aren't listed, except a plugin's, since Claude Code doesn't apply that setting to them. `.trash` and other folders with a dot in front are skipped silently.
  - a plugin with 7 skills and 1 server -> one line for the plugin with these 8 names. Never "Claude Code doesn't use it either".
- R15. The test for slow lines SHALL count processor time instead of time on the clock, with the same 5 seconds.
- R16. WHEN a package is updated, THE SYSTEM SHALL pass every test with it, one package at a time. One that can't without a change to a spec stays at its version, and the packet says why.
- R17. WHEN `--dry-run` runs on Hieu's setup, THE SYSTEM SHALL leave every file it reads or could write unchanged (A3 aside), and its output SHALL show none of the five problems found on 2026-12-28.
- R18. WHEN port, check, a second port and undo run on a throwaway copy of that setup with dummy keys and two copied projects, THE SYSTEM SHALL have everything loaded by the real Codex, change nothing the second time, show no key, and leave the copy as it was.

## Constraints
- No new package. Exact versions stay pinned, installed without their install scripts.
- The copy lives in a private temporary folder and is deleted after the try.
- Hermitcrab never runs git in a project and never commits there.

## Out of scope
Moving plugin or account skills; `CLAUDE.md` files deeper inside a project; `CLAUDE.local.md`; a project's own skills, servers and settings; rewriting lines inside a project's file; the real port; macOS and Windows runs.

## Changes to earlier specs
- MODIFIED claude-code-to-codex R3 (folder names, R13 here), R23 and D7 (feedback stays with its project, R3 here), R24 (order inside a project, folders named in the block, R5 and R6 here), and its out of scope "setup inside a project's own folder" (one link, R9 here).
- MODIFIED self-check R14 (what is suggested for a line of memory, R1 here), and its out of scope "checking project folders" (R12 here).
- The design and the blueprint are Claude Docs. The packet gives the lines to change there.

## Clarifications
Hieu, 2026-12-28:
- Feedback from one project stays with it: "1,3 as you recs".
- The locked timing test may count processor time: same answer.
- A project without `AGENTS.md`: "we should create agents.md when codex missing".

Hieu, 2026-12-28, after the review ("as your recs, polish all and commit into main"):
- MODIFIED R14: a plugin's skills are listed also when `skillOverrides` switches them off.
- MODIFIED D4: Secretlint stays at 15.1.0 and rulesync at 53.1.0 until 15.5.0 and 57.0.0 have been out for a week (2027-01-04). Both already pass every test.

Decided by the agent, open to Hieu's veto:
- D1. The new `AGENTS.md` is a link and not a copy (see core.md).
- D2. A mention of a project's `CLAUDE.md` in the global instructions still becomes `AGENTS.md`, since that file now exists.
- D3. Plugin and account skills are listed, not moved, as the blueprint says.
- D4. Packages, in this order: tsdown 0.23.13, Codex 0.180.0, Secretlint 15.5.0, rulesync 57.0.0. `@types/node` stays at 24, the oldest Node the program supports.
