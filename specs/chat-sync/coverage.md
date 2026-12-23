# Coverage: ChatGPT chats to Claude

| R | Tests | Result |
|---|---|---|
| R1 | `import` (7), `claude-app` (1), `reviewed` (3) | pass |
| R2, R3 | `import` (4), `reviewed` (2) | pass |
| R4 | `import` (1) | pass |
| R5 | `import` (4), `reviewed` (6) | pass |
| R6 | `import` (2), one with the real Codex and a stand-in for the model | pass |
| R7 | `import` (2, one over random quotes), `reviewed` (1) | pass |
| R8 | `import` (3), `reviewed` (23) | pass |
| R9 | `import` (3), `reviewed` (8) | pass |
| R10 | `import` (2), `reviewed` (3) | pass |
| R11, R16 | `claude-app` (9), `reviewed` (7) | pass, with a made-up desktop |
| R12 | `claude-app` (3), `reviewed` (4) | pass |
| R13, R14 | `claude-app` (5), `reviewed` (4) | pass, with a made-up answer from Claude |
| R15 | `claude-app` (2) | pass |
| C1, C3 | `import` (1), `claude-app` (1), `reviewed` (2), `costs` (3) | pass |

Tried by hand: the real Claude Code 2.1.356 read a made-up export with a stand-in for the model. Its request held no tools.

All tests of the project: 699 pass. Lines covered: 97.9%.

Converge: every step of the core map exists.
