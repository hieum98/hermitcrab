# Brief: Claude Code to Codex

One run, four milestones, then one review packet. All on Claude's own cloud computer with made-up files.

## Milestones
| # | Builds | Requirements | Done when |
|---|---|---|---|
| 1 | The rulesync and foxpack wrappers, a Codex plan | R1 to R15 | Every test in the design's two test tables has a result, except the two that need a real ChatGPT export and the one that needs a signed-in Codex, and the real Codex program lists the servers and shows the rules |
| 2 | Core, local store, writing and undo | R16 to R22 | A made-up setup goes in, comes out, and is undone byte for byte |
| 3 | Memory as facts, the `AGENTS.md` block, `about-me` | R23 to R26 | 500 facts fit the limits, and a push after a pull brings nothing personal back as setup |
| 4 | `push`, `pull`, `port`, `status`, `undo` | R27 to R33 | One edited skill and one edited fact show as exactly two changes, and both reach Codex |

## Run plan
No bulk jobs: no training, no paid API calls, nothing over 10 minutes. So there is no launch to approve.

## Budget
- Paid services: $0.
- Work: at most one session's work per milestone, four in all. The Talapas cost meter isn't on this computer, so the packet reports files, tests and elapsed time, not dollars.

## Stop early if
- rulesync can't carry rules or MCP servers even with the marked sections.
- anything writes outside a temporary folder or a made-up home.
- the real Codex program refuses a plan, and the fix would change the core idea.
- a step needs an account, a key, a real setup, or something published.

## Answers to foreseeable forks
- rulesync fails on one kind of item -> write that one converter by hand, keep rulesync for the rest.
- rulesync or Codex releases a new version during the run -> stay on the pinned one, note it.
- the 80% rule pairs too much or too little on made-up facts -> keep 80%, report the misses. It gets tuned on real data.
- `AGENTS.md` too long -> warn. Never shorten the user's text.
- a test in the project can't run here (macOS, Windows, a signed-in Codex) -> list it as not checked.

## What the user reads
Only `review.md`, one page, at the end or at a stop. It asks to commit, on branch `sdd/claude-code-to-codex`, local only.
