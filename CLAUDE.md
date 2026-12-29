# Hermitcrab

Moves an AI setup and memory from one AI to another through a store the user owns.

- **Chain** (upstream first): design Doc -> blueprint Doc -> `specs/*/spec.md` -> `CLAUDE.md` -> code -> tests.
- **Tests:** `test/` follows the folders of `src/`, with shared parts in `test/helpers/`. A feature in the making keeps its own in `test/<feature>/` until its test merge. Run with `npm test`. Made-up data only.
- **Bulk work:** over 10 minutes, any paid API call, or more than 20 files written.
- **Never:** write outside a temporary folder or a made-up home in a test; put a key value in a store, log, error or test file; push, publish or commit during a run.
