# Review: Codex's self-check, and ChatGPT chats to Claude

**Status.** Both parts are built, and all 35 requirements have passing tests. The run ended because no work is left. It's committed on Claude's computer. Nothing was published, and nothing ran on your setup.

## Question, answered on 2026-12-22
**Commit?** Yes. Six commits on this computer only. The self-check's third milestone shares one with the chat sync's first, since no snapshot was taken in between. Next: you try it on your setup. The test merge is done, see `../real-setup/review.md`.

## What you do, and what runs by itself
- **By itself:** finding the export, reading it, comparing, writing to Codex, checking there, opening Claude with the message filled in, and the report.
- **You:** one list with a suggested answer on each line, and one key for all of it. Any line can have your own words, typed or pasted.
- **Still by hand:** asking ChatGPT for the export, since it's behind your sign-in and OpenAI's terms bar programs from doing it. Pressing Send in Claude, since no link sends by itself. Copying Claude's answer for the check, which you can skip.

## Decided alone, riskiest first
- What counts as private is a list of English words, plus what the AI says. Private things are left out unless you pick them. The list can miss some, so look at the list before you press y.
- Of two facts that contradict, the one you said last is suggested, also over one you saved. The report names each replacement.
- With only an API key, reading costs money: the question says so, `--yes` skips it, and Codex doesn't read by itself.
- Facts you turn down are kept in the personal half of the store, so they never come up again.
- `--yes` lets your AI read the newest 200 chats, and takes the suggested answer for everything.
- What Claude remembers in other words counts as arrived, and the report shows both versions.
- The planned "about me" skill for Claude's app is dropped: it was one more upload by hand.

## Locked tests changed
| Test | Clause | Why | Reviewer |
|---|---|---|---|
| `cli`, `cut-off`, `cli-codes`, `cli-packed`, `review-5` | self-check R14, R16 | one list in place of many questions | follows |
| `review-1`, `chatgpt-foxpack` P13 | R12 | long messages stay whole | justified |
| `claude-app`, the export check | R13 | also covers an export from before the message | not checked |

## Evidence
- **699 tests pass**, with 97.9% of lines covered. 62 source files, 42 test files. Requirement by requirement: `coverage.md` in both folders.
- Two fresh reviewers reported 45 problems. 80 of the 99 tests written for them failed before the fixes.
- The real Codex confirms what it loaded. The real Claude Code and the real Codex read made-up chats without any tool.
- The packed program ran a port and an import in a real terminal, with a paste.

## Flags still open
- The fixes after the review had no second reviewer.
- `cli/import.ts`: whatever you copy after the request counts as ChatGPT's answer. The list shows it before anything is saved.
- `connectors/chatgpt/parse.ts`: canvas texts and tool output aren't in a chat's file.

## Not checked
A real ChatGPT export; Claude's desktop app and its links; ChatGPT's settings page; a signed-in Codex or Claude Code; how well the AI picks facts; macOS and Windows; any real setup.
