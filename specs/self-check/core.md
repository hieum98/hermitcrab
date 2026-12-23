# Core idea: Codex checks itself after a sync

**Intuition.** Writing the files doesn't prove that Codex uses them, and a line that made sense in Claude Code can be useless in Codex. So after every sync two checks run. First Codex's own program is asked what it loaded, which is a fact and not an opinion. Then Codex reads its new instructions and points at lines it can't follow, with fixes. You choose each fix. It's kept as "this line, in Codex, reads so", and your CLAUDE.md never changes.

```
port / pull --> one list, each line with a suggested answer --one yes--> files written
   |
   +-- 1. arrived?  codex debug prompt-input, mcp list, models  vs  what was written  --> loaded / not loaded, and why   (new, no AI)
   |
   +-- 2. fits?     fixed rules (already in the one list)  +  Codex itself (no shell, no network)
                        --> line + reason + fixes --> you choose --> kept for Codex --> written (undo works)   (new)
next sync: same line -> same fix, no question.   line edited -> asked again.
```

**Worked example.** CLAUDE.md says "Search with a Sonnet subagent". Codex lists 12 models you can pick and none is Sonnet. Hermitcrab shows the line and offers: (1) "Search with a helper on `gpt-6-luna`", Codex's fast, cheap model; (2) call Sonnet through Claude Code, since `claude` is on this computer; (3) your own words; (4) leave it. You take 1. AGENTS.md gets that line, CLAUDE.md still says Sonnet, and next month's sync doesn't ask.

**Key decision.** Codex suggests, Hermitcrab checks and writes. A suggestion counts only if the line it quotes is really there and the model it names is really on Codex's list. Rejected: rewriting words automatically, as Codex's own import does (it turns `claude-opus-5-6` into `Codex-opus-5-6`); a note in AGENTS.md that tells Codex to check itself (it costs room in every session and proves nothing).
