# Review: Claude Code to Codex

**Status.** All four milestones are built and all 33 requirements have passing tests. The run ended because no work is left. It's committed on Claude's computer. Nothing was published or run on your setup.

## Questions, answered on 2026-12-22
1. **Commit?** Yes. Done on this computer only, one commit per task.
2. **How should keys be found?** Secretlint's rules run besides mine (T25). They added no false alarm over 5,520 open source files.
3. **Two lines in the spec.** Both corrected. Hieu added that `CLAUDE.md` and `AGENTS.md` are always read whole. They are, and a file named inside a sentence comes along too (T26). A 200 KB `AGENTS.md` loads whole in the real Codex.

## Decided alone, riskiest first
- MCP servers for Codex are written by my own code. rulesync wrote key references that Codex would take literally.
- A file or skill that seems to hold a key is held back whole. `hermitcrab:not-a-key` on that line lets it through, except for well-known kinds of key.
- What was decided about each line of memory is kept on the computer, in `state.json`. An unchanged line never asks again.
- Something removed in Claude Code stays in the store and in Codex unless you say otherwise.
- `hermitcrab` stops when `CLAUDE_CONFIG_DIR` or `CODEX_HOME` points to another folder.
- Without a terminal, every command only reports. `undo` asks first, too.

## Locked tests changed
| Test | Clause | Why | Reviewer |
|---|---|---|---|
| `package` | made-up homes only | used the real home for npm | holds |
| `merge`, mirror property | R19 | its table lacked "differs" | holds |
| `about`, R25 | R25 | claimed that Codex cuts the file | holds |
| `memory`, key search | R23 | matched the test folder's own name | holds |
| `cli-codes`, real terminal | R31 | the shell in between changed the exit code | holds |
| `review-5`, random edits | R30 | its made-up user gave answers that weren't offered | not checked |
| `imports`, a file named in a sentence | R5 | the spec changed with Hieu's answer | not checked |
| `package`, who may use what | R4 | Secretlint is allowed in `guard` | not checked |

## Evidence
- **483 tests pass** after T25 and T26 (469 before, with 96.8% of lines covered). 36 source files (3,776 lines), 33 test files. About two hours, $0. Requirement by requirement: `coverage.md`.
- The real Codex shows the ported rules, servers, memory and skills. The packed program ran a whole port in a real terminal.
- A port, a push and an undo were each stopped at every single write. The next run always ended well.
- 20 planted keys, four random sets: none in the store, the screen or Codex's files.
- One edited skill and one edited fact: exactly two changes, and both reached Codex.
- Five fresh reviews gave 72 flags. All are fixed but one, below. The fixes for the last 13, and T25 and T26, had no review of their own. A reviewer's random test (384 made-up homes, six rounds each) backs them.

## Not checked
macOS, Windows and the CI file; a signed-in Codex, or one starting a server; whether Codex loads a subagent; a real ChatGPT export; any real setup.

## Flags still open
- `src/bridge/temp-home.ts`: old temporary folders of cut-off runs are cleaned up by their name and age. Kept on purpose.
- `src/apply/apply.ts`: backups of Codex's files are never deleted. They hold whatever those files held, keys included.

## Next
You try it on a real setup, starting with `--dry-run`. The test merge is done, see `../real-setup/review.md`.
