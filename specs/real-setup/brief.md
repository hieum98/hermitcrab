# Brief: what the first real setup showed

| # | Builds | Requirements | Done when |
|---|---|---|---|
| 1 | Memory keeps its words, its project and its order | R1 to R6 | A made-up setup with research notes that name Claude models arrives word for word with `--yes`, and feedback from one project is only in that project's part |
| 2 | The link in each project | R7 to R13 | The real Codex loads a made-up project's `CLAUDE.md` through the link, a run cut off at every write ends well, and undo leaves the project as it was |
| 3 | The report, package updates, the real try | R14 to R18 | All tests pass, the dry run on Hieu's setup shows none of the five problems, and the full cycle passes on the copy |

## Run plan
No bulk jobs, no GPU, no paid API calls. Approving this brief approves:
- the test suite on the login node, in 4 parts with at most 16 workers at low priority (about 3 minutes);
- `--dry-run` on the real setup, with a fingerprint of it before and after;
- the full cycle on a throwaway copy with dummy keys, always with `--no-ai`;
- package updates inside `code/`, and the Codex program under Node 20 if 0.180.0 passes.

Not approved: a real port, or anything written in `~/.claude`, `~/.agents` or a real project.

## Budget
- Paid services: $0. Agent: at most $40 on the meter, counted from the handoff.
- Start of the meter: $2.53, 12.8 min elapsed (2026-12-28).

## Stop early if
- the real setup or a real project changes during a try.
- a link in a project can't be made and undone safely with the present backup and undo.
- the real Codex doesn't load a project's text through the link.

## Answers to foreseeable forks
- rulesync 57 converts differently -> keep it only if the locked tests pass as they are. Otherwise stay on 53.1.0.
- a new version of Codex reads links differently -> stay on 0.179.0.
- the real dry run shows a new problem -> a small one inside R1 to R14 gets a test and a fix. Anything else goes in the packet.
- a locked test contradicts a MODIFIED requirement above -> it's changed, logged and shown in the packet.
