# Core idea: Claude Code to Codex

**Intuition.** Other people's converters are useful but write where they like, so they only ever see a throwaway copy. Everything collected goes through one store the user approves, and everything written comes out as a plan the user approves. Remembering what was last agreed makes the next run, weeks later, show only what changed.

```
real Claude home --copy, names for keys, pull in @files--> temp home --rulesync--> setup   (new: all but rulesync)
Claude memory ------------------------------------------------------------------> facts   (new)
setup + facts --compare with last agreed--> user accepts --> local store (general | personal)   (new)
store --rulesync in a temp home + fit for Codex + about-me--> plan --> user says yes --> back up, write, undo   (new)
```

**Worked example.** Claude Code has server `gh` with `GITHUB_TOKEN=<key>` and the memory "prefers short answers". Codex has its own server `mine` and a comment. After a yes, `config.toml` holds the old text, comment included, then a marked section with `gh` and `env_vars = ["GITHUB_TOKEN"]`. `AGENTS.md` gains a marked block with "prefers short answers". The key is nowhere. A second run says "nothing changed", and undo puts both files back exactly.

**Key decision.** Use rulesync's conversion, never its writing. Rejected: let it write and undo on trouble (it lost a comment and the user's own text in the probe); write every converter ourselves (rulesync already follows both tools' format changes).
