# Coverage: ChatGPT chats to Claude

| R | Tests | Result |
|---|---|---|
| R1 | `chatgpt/import` (7), `claude-app/message` (1), `chatgpt/import-more` (3) | pass |
| R2, R3 | `chatgpt/import` (4), `chatgpt/import-more` (2) | pass |
| R4 | `chatgpt/import` (1) | pass |
| R5 | `chatgpt/import` (4), `chatgpt/import-more` (6) | pass |
| R6 | `chatgpt/import` (2), one with the real Codex and a stand-in for the model | pass |
| R7 | `chatgpt/import` (2, one over random quotes), `chatgpt/import-more` (1) | pass |
| R8 | `chatgpt/import` (3), `chatgpt/import-more` (23) | pass |
| R9 | `chatgpt/import` (3), `chatgpt/import-more` (8) | pass |
| R10 | `chatgpt/import` (2), `chatgpt/import-more` (3) | pass |
| R11, R16 | `claude-app/message` (9), `claude-app/arrived`, `claude-app/desktop` (7) | pass, with a made-up desktop |
| R12 | `chatgpt/whole-chats` (3), `chatgpt/import-more`, `chatgpt/whole-chats` (4) | pass |
| R13, R14 | `claude-app/message` (5), `claude-app/arrived` (4) | pass, with a made-up answer from Claude |
| R15 | `claude-app/message` (2) | pass |
| C1, C3 | `chatgpt/import` (1), `claude-app/message` (1), `chatgpt/import-more` (2), `chatgpt/costs` (3) | pass |

Tried by hand: the real Claude Code 2.1.356 read a made-up export with a stand-in for the model. Its request held no tools.

All tests of the project: 699 pass. Lines covered: 97.9%.

Converge: every step of the core map exists.
