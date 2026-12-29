# Coverage: what the first real setup showed

| Requirement | Tests in `test/real-setup` | Result |
|---|---|---|
| R1 | `memory`: word for word with `--yes`, a fix can still be picked, property over random lines | pass |
| R2 | `memory`: seven lines in quotes, code and plain text, property over code spans | pass |
| R3 | `memory`: by type, in the home folder, and what reaches Codex | pass |
| R4 | `memory`: a home behind a link | pass |
| R5 | `memory`: folder, file and order; two folders that look alike; a second port | pass |
| R6 | `memory`: the sentence, no facts of a project, 120 folders within the limit | pass |
| R7 | `links`: one yes and the real Codex loads the text, inside and outside the home folder; 96 kinds of projects keep what they have; `pull`, and a home with nothing else; two names for one folder | pass |
| R8 | `links`: a broken link is reported and left; `check` names a link whose file is gone | pass |
| R9 | `links`: nine plans that name another place are refused, a taken place too | pass |
| R10 | `links`: undo, also when something else stands there; `port` and `undo` cut off at every write | pass |
| R11 | `links`: no second question; turned down, deleted, later, `--again`; saving only | pass |
| R12 | `links`: 32 KB, `@path` lines, a closed folder, a disk without links | pass |
| R13 | `links`: planted account data, a key and line breaks in folder names, nothing in the store | pass |
