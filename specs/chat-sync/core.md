# Core idea: ChatGPT chats to Claude

**Intuition.** Claude has no way in for old chats, only for memory. And most of a chat is of no use later: what counts is what you said about yourself and your work. So Hermitcrab reads your ChatGPT export on your computer, finds those facts with your exact words as proof, and you accept them into the same store that already feeds Codex. A chat you want to carry on comes along whole, as a file.

```
ChatGPT export.zip --> chats new since last time --> your own messages, keys removed
      |                                                  |
      |                            text rules + your own Claude Code or Codex (no tools)     (new)
      |                                                  |
      |                         fact + your exact words --quote really there?--> you accept --> store (built)
      |                                                                                         |
      +-- chats you pick --> one file each          text to paste + about-me skill for Claude <-+--> Codex   (new | built)
                                                         |
                              Claude's memory export --> what arrived, what didn't   (new)
```

**Worked example.** In March you wrote "please always use metric" in a chat about recipes. The fact "Always use metric" shows with that sentence and date. You accept. Hermitcrab gives you `[2026-03-04] - Always use metric` to paste into Claude's memory import, and Codex gets it on the next sync. In January you export again: only new and changed chats are read, and nothing you rejected comes back.

**Key decision.** Move what the chats say about you, and move whole chats only when you pick them. Rejected: moving every chat (Claude takes no import of them, and a study found that a model given another model's raw history picks up its habits); driving the websites with your sign-in (OpenAI's terms bar pulling data out automatically).
