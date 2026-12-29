# Core idea: what the first real setup showed

**Intuition.** Memory is a record, so Codex gets it in the user's words and with the project it belongs to. Only instructions are fitted to Codex. A project's instructions already stand in its `CLAUDE.md`, so Codex gets a second name for that file, not a second copy.

```
memory line --type user---------> every session (block in AGENTS.md)
            --type feedback, ...-> about-me, under its project and file        (new: feedback too, grouped by file)
line that names Claude things --in CLAUDE.md, rules, skills--> fix suggested
                              --in memory-------------------> left as it is    (new)
project with CLAUDE.md, no AGENTS.md --> plan: AGENTS.md -> CLAUDE.md --one yes--> link made, undo removes it   (new)
```

**Worked example.** Project `app` has a 5 KB `CLAUDE.md` and the feedback "Run at most 10 helpers". The list shows "new: /work/app/AGENTS.md, a link to CLAUDE.md". After the yes, Codex started in `/work/app` loads the 5 KB, and the block says to open `about-me` there first, where the feedback stands. In another project Codex sees neither. A later edit to `CLAUDE.md` reaches Codex without a sync.

**Key decision.** A link, not a copy. Rejected: a converted copy (it could also fit lines to Codex, but it's out of date after every edit until the next sync, and a change made in it would be lost for Claude); a Codex setting that reads `CLAUDE.md` (nothing to create, but it works only for this user's Codex, and Hieu chose the file).
