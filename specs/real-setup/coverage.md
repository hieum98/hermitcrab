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
