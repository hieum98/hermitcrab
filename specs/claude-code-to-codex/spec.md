# Spec: Claude Code to Codex, first usable version of Hermitcrab

Source: the design and build blueprint Hieu approved on 2026-12-22 (blueprint tasks 1 to 14), and probes the same day of rulesync 53.1.0 and Codex 0.179.0 with made-up files. Follows the SDD skills on Talapas, last changed 2026-12-21.

## Assumptions
- A1. Only made-up files are used. No real person's setup, memory, chats or keys.
- A2. Linux with Node 24.15 or newer. macOS and Windows get a CI file that does not run here.
- A3. Codex runs without a sign-in, so tests show what Codex loads, not how well a model uses it.
- A4. Hieu tries it on a real setup after this feature, before GitHub, Drive or ChatGPT are built.

## Goal
A developer runs one command and their Claude Code setup and memory work in Codex. They see every change first, can undo it, and a run weeks later shows only what changed. Nothing needs an account.

## Requirements

### Milestone 1: borrowed parts
- R1. WHEN the bridge collects or plans, THE SYSTEM SHALL leave every file outside its own temporary folder unchanged, and delete that folder, also when a step fails.
  - ordinary home -> same file hashes before and after; no `hermitcrab-*` folder left. Property: holds for any home.
- R2. WHEN a Claude Code home is collected, THE SYSTEM SHALL return its rules, skills with all their files, subagents, commands and MCP servers as one setup tree.
  - ordinary home -> `rules/CLAUDE.md`, `rules/git.md`, `skills/review/SKILL.md`, `skills/review/scripts/run.sh` (still executable), `subagents/tester.md`, `commands/fix.md`, `mcp.jsonc`.
  - empty home -> an empty tree and no error.
- R3. WHEN `.claude.json` is read, THE SYSTEM SHALL pass on `mcpServers` and the folder names under `projects`, and nothing else (real-setup R13).
  - a planted account email and history text -> appear in no output and no temporary file.
- R4. WHEN an MCP server has an `env` or `headers` value, THE SYSTEM SHALL replace the value with a named reference and return only the name.
  - `env.GITHUB_TOKEN = <key>` -> `${GITHUB_TOKEN}`; `Authorization: Bearer <key>` on server `remote` -> `Bearer ${REMOTE_AUTHORIZATION}`; two servers with the same name and different values -> `X` and `X_2`; an existing `${VAR}` is kept.
  - IF an argument or address looks like it holds a key, THE SYSTEM SHALL leave that server out and say why, without showing the key.
  - Property: for any planted value, it is in no output, warning or error.
  - Secretlint's rules run besides Hermitcrab's own, over everything that would be saved.
- R5. WHEN an instruction file has an `@path` line, THE SYSTEM SHALL put that file's text in its place, once, up to 4 levels deep.
  - a file named inside a sentence, like "See @docs/setup.md" -> its text follows at the end, under a line that names it, since Claude Code loads it too.
  - a loop -> stops; a missing file -> the line stays and is reported; `@path` inside a code block -> left alone; a file outside the home's `.claude` folder and the home itself -> not read, reported.
- R6. WHEN a Codex plan is made, THE SYSTEM SHALL return the changes without writing any, each with the current file's hash and the commands it would let Codex run.
- R7. WHEN Codex already has the user's own content, THE SYSTEM SHALL keep every line of it.
  - own `AGENTS.md` text, own servers and a comment in `config.toml` -> all still there, in the same order, on the first run.
  - a server, skill or subagent of the same name with different content -> the user's stays, and it is reported as a clash.
  - a `config.toml` that does not parse -> no change to it, reported.
- R8. WHEN a plan is applied and made again with the same input, THE SYSTEM SHALL return no changes. Property: holds for any setup.
- R9. WHEN one skill is edited after a plan was applied, THE SYSTEM SHALL return exactly the change to that skill. WHEN one is removed, exactly its removal.
- R10. WHEN an MCP server is written for Codex, THE SYSTEM SHALL use only forms Codex reads.
  - `env: {X: "${X}"}` -> `env_vars = ["X"]`; a bearer header -> `bearer_token_env_var`; SSE -> left out and reported; `${...}` in an address or arguments -> left out and reported.
- R11. WHEN something does not carry over, THE SYSTEM SHALL list it with a reason.
  - subagent `tools` and `model`, skill `allowed-tools`, hooks, permissions, a command's shell line -> one entry each. A plain setup -> an empty list.
  - a rule limited to `**/*.py` -> its text arrives under the line "Applies only to files matching `**/*.py`." and is listed, since Codex always loads it.
- R12. WHEN a command is written for Codex, THE SYSTEM SHALL make it a skill of the same name, with `$ARGUMENTS` put into words.
- R13. WHEN a ChatGPT export is read, THE SYSTEM SHALL return every chat on the branch the user last saw.
  - one file and the same chats split over three -> equal results; a broken ZIP, a ZIP without chats, or one over the size limit -> a clear error.
  - custom instructions -> both halves come back: what the user said about themselves and how they want answers.
- R14. THE SYSTEM SHALL run as `hermitcrab --version` from the packed package, and each folder SHALL import only what the blueprint's table allows (`core`: nothing but `zod`).
- R15. WHEN a plan is applied to a made-up home, the real Codex program SHALL accept the result.
  - `codex mcp list` in that home -> shows every planned server; `codex debug prompt-input` -> holds the user's own text, the collected rules once, and each skill's name. Neither needs a sign-in.


### Milestone 2: core, local store, writing and undo
- R16. WHEN a settings, state or store file is damaged, THE SYSTEM SHALL name the file, say that nothing was changed, and leave it as it is.
  - half a JSON file -> exit 1, same bytes afterwards.
- R17. WHILE one run is working, a second run SHALL stop and say so. IF the first run's process is gone, THE SYSTEM SHALL take over its lock.
- R18. WHEN a new fact is compared with the saved ones, THE SYSTEM SHALL use the first of these that fits: rejected before -> hidden; same text after tidying -> source added; same place, new text -> update; same kind, at least 4 words each, 80% of the shorter one's words shared -> shown as a pair; else new.
  - "I prefer tabs" and "User prefers tabs." -> pair or same, never two silent copies; "works at A" and "works at B" -> both shown. Tidying is for comparing only: the saved text is what the user wrote, byte for byte.
- R19. WHEN a setup file differs between this computer and the store, THE SYSTEM SHALL follow the design's merge table, with the last agreed version as the base.
  - only one side changed -> that side; both, not overlapping -> combined and shown; overlapping -> the user picks, and no file ever holds conflict marks; removed here -> kept in the store unless the user says "everywhere"; no last version and different -> ask.
  - Property: merging any version with itself changes nothing, and swapping which side changed gives the mirrored result.
- R20. WHEN something is saved to the local store, THE SYSTEM SHALL keep general items and personal items in two separate folders, readable only by the user, with a new snapshot for each personal save.
  - setup and lessons -> `general/`; every fact about the user, and anything unsure -> `personal/`. Reading back gives exactly what was saved. A path that is absolute or has `..` -> refused.
  - two saves based on the same version -> both survive, and the next read merges them.
- R21. WHEN a plan is applied, THE SYSTEM SHALL first check that no file has changed since the plan was shown, then back up, write beside the target and rename.
  - a file changed in between -> nothing written, plan again; a failure at any step -> everything already written is put back.
- R22. WHEN the user runs undo, THE SYSTEM SHALL restore every file of the last run byte for byte, including its permissions, and remove files that run created.
  - a file the user edited since -> left alone and named. Property: apply then undo gives the same home, for any plan.

### Milestone 3: memory
- R23. WHEN Claude Code memory is collected, THE SYSTEM SHALL turn each bullet or short paragraph into one fact with its place, and keep a longer passage (over 500 characters) whole as one note. Each fact keeps the heading it stood under, since a heading like "Never do these" turns the lines below it around.
  - a file with 3 bullets -> 3 facts; a file about the user (its type is `user`), or feedback in the home folder's own memory -> scope `all`; any other, feedback given in a project too -> scope `project:<name>` (real-setup R3); one bullet edited, collected again -> one update, not a new fact; the index file `MEMORY.md` -> its link lines are skipped, its other lines are read.
  - text that looks like a key -> held back and reported without the key.
- R24. WHEN facts are written for Codex, THE SYSTEM SHALL put a block of at most 4 KB in `AGENTS.md` and the rest in a skill named `about-me`.
  - 500 facts -> block at most 4,096 bytes, no fact cut in the middle, every active fact in the block or the skill. Order: instructions, then preferences, newest first.
  - The block itself says what `about-me` holds and when to open it, because Codex shows the model only a skill's name.
  - a project fact -> only in the skill, under that project's folder and the memory file it stood in. The block names those folders (real-setup R5, R6). Retired and rejected facts -> nowhere.
- R25. THE SYSTEM SHALL read `CLAUDE.md` and `AGENTS.md` whole and carry them whole, never shortened, whatever their size. IF `AGENTS.md` would pass 32 KiB, THE SYSTEM SHALL say so before writing, since Codex shows a warning above that.
  - a 200 KB `CLAUDE.md` with files it pulls in -> every line arrives in `AGENTS.md`, and the real Codex loads them all.
- R26. WHEN Claude Code or Codex files are collected after a pull, THE SYSTEM SHALL skip everything Hermitcrab itself wrote.
  - push after pull -> no text from the personal store appears as setup.

### Milestone 4: the commands
- R27. WHEN `push` runs, THE SYSTEM SHALL collect, compare with the store, show new, changed and removed items in groups, and save only what the user accepts. One yes takes all suggested answers (self-check R14).
  - each group: accept all, choose, or skip, for whoever wants to go through them; pairs and clashes are always asked one by one. A rejected fact does not come back.
- R28. WHEN `pull --to codex` runs, THE SYSTEM SHALL show every file to add, change or remove, every command Codex could then run, and what is left out, and write only after a yes.
- R29. WHEN `port --from claude-code --to codex` runs, THE SYSTEM SHALL do both in one go. `status` lists changes and writes nothing; `undo` undoes the last pull.
- R30. WHEN any of these runs a second time with nothing changed, THE SYSTEM SHALL say so and write nothing. WHEN one skill and one fact were edited, exactly two changes show and both reach Codex.
- R31. IF there is no terminal and no `--yes`, or `--dry-run` is given, THE SYSTEM SHALL write nothing and exit 2 when something needs a yes. Exit codes: 0 done, 1 error, 2 needs the user, 3 stopped by a privacy check.
- R32. Key values SHALL appear in no store, plan, report, error, log or backup made by `push`. Property: 20 planted keys across all inputs, none found in anything Hermitcrab writes outside Codex's own backup.
- R33. IF the run is cut off at any write, THE SYSTEM SHALL lose nothing, and the next run SHALL finish or undo it.

## Constraints
- Exact versions pinned. Packages installed without their install scripts.
- rulesync runs in its own process with only the settings it needs.
- Error text never holds file contents.
- Made-up homes only: every test sets its own home folder and Hermitcrab folder. A test fails if it would touch the real ones.
- Nothing Hermitcrab reads is followed as an instruction.

## Out of scope
GitHub, Google Drive and their sign-ins; the setup and review pages; ChatGPT to Claude beyond reading an export; the AI reader; storing key values; `forget` and `publish`; hooks and permissions beyond listing them; setup inside a project's own folder, except a link to its `CLAUDE.md` (real-setup R7).

## Clarifications
Settled by Hieu, 2026-12-22, in the design: use without accounts; key values stay on the computer; Claude Code to Codex first; developers first; approve before saving; private by default. "ok, go ahead make sure to read sdd skills related in talapas to develop on your own clound machine so it will not affect my currnet setting."

Found by running the tools, 2026-12-22:
- C1. rulesync's global import writes subagents and commands to the current folder, the rest to the home folder. So it runs with the temporary home as both.
- C2. rulesync drops comments from `config.toml` and replaces `AGENTS.md` on its first run. So only its converted output is used, placed in marked sections of the user's files.
- C3. rulesync's result does not list lost hooks, tools, models or path limits. So Hermitcrab works them out itself.
- C4. rulesync writes a local server's key reference in a form Codex passes on literally. So Hermitcrab writes `env_vars`.
- C5. foxpack keeps only the "about you" half of custom instructions. So our copy adds the other half.
- C6. Codex 0.179.0 leaves skill descriptions out of what the model sees (`omit_skill_descriptions` is on by default). So the block in `AGENTS.md` has to say when to open `about-me`.

Answers to the review of 2026-12-22 (Hieu: "Questions: as your rec but shouldn't cut the agent.md or Claude.md we should read all." and "Commit it."):
- ADDED to R4: Secretlint's rules besides our own.
- MODIFIED R5: a file named inside a sentence arrives too. Before, it was only listed.
- MODIFIED R23: a fact keeps its heading.
- MODIFIED R25: both files are read and carried whole. The reason for the warning is corrected: Codex 0.179.0 warns above 32 KiB and reads the file in the home folder whole.
- MODIFIED R27, R28, R29 and R31 later that day, with Hieu's wish for as few manual steps as possible: see `specs/self-check/spec.md`, R14 to R19.
- The two new wishes in the same message, Codex checking itself after a sync and syncing chats, get specs of their own.

Decided by the agent, open to Hieu's veto:
- D1. Same name on both sides (skill, server, subagent): the user's Codex version stays, and the clash is listed.
- D2. A path-limited rule goes into `AGENTS.md` with one line in front naming the files.
- D3. A command with the same name as a skill: the skill wins, and the command is listed.
- D4. A server whose address or arguments hold a key or a `${NAME}` is left out and listed.
- D5. Hooks and permissions are listed only. rulesync's own permissions output would also switch on automatic approvals, so it is never used.
- D6. Something deleted in Claude Code stays in the store unless the user says "everywhere".
- D7. Claude Code keeps all memory in project folders. Facts about the user count for every project; the rest stay with their project, feedback included, and so does anything without a type. The user can change this while approving.
- D8. In this version everything stays on the user's computer, in the same two halves that will later go to GitHub and Drive. Setup goes to the general half unread; the check that finds personal lines in it is built before GitHub is connected.
- D9. The code stays on Claude's cloud computer with a copy in the project's files. No GitHub repo until Hieu asks.
