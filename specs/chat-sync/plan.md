<!-- from: spec.md@78c82049 core.md@583283ce brief.md@d41f2b93 -->
# Plan: ChatGPT chats to Claude

No new packages. The text rules come from foxpack (MIT, in NOTICE already).

## Core map
| Step of the sketch | File | Function | Fixed in |
|---|---|---|---|
| Export found and read | `connectors/chatgpt/find.ts`, `zip.ts` | `findExport(home)`, `readChatGPTExport` | M1 |
| New since last time | `machine/chats.ts` | `readChats`, `settleChats` | M1 |
| Text rules | `connectors/chatgpt/rules.ts` | `factsByRules(chats)` | M1 |
| Own Claude Code or Codex, no tools | `connectors/reader.ts` | `findReader(...)`, `Reader.read(prompt, schema)` | M1 |
| Quote really there? | `connectors/chatgpt/facts.ts` | `factsByAI(chats, reader)`, `isQuoted` | M1 |
| One list, one yes | `cli/chats.ts`, `cli/import.ts` | `gatherChats`, `importChats` on `review` | M1 |
| Message filled in for Claude | `connectors/claude-app/message.ts` | `todosFor(facts, there)`, `messagesFor(todos)` | M2 |
| Open, copy, paste | `bridge/desktop.ts` | `desktop(platform, env, home)` | M2 |
| What arrived | `connectors/claude-app/arrived.ts` | `whatArrived(todos, text)` | M2 |
| Whole chats | `connectors/chatgpt/whole.ts` | `chatAsFile(chat)` | M2 |

## Shapes
- `ChatFact { text, kind, chat, title, date, quote, isPrivate }`. M1.
- `Source` gets `quote?`: the user's exact words. M1.
- `machine/chats.json`: chat id -> print of the user's own messages. `machine/chat-facts.json`: found but not decided yet, so that nothing is read twice. M1.
- `machine/claude-app.json`: fact id -> text, for what is known to stand in Claude, and when a message was last handed over. M2.

## Invariants
- Chat text goes only to the user's own AI, after a yes. It's in no store, log or error.
- An AI that reads chats has no tools. What it returns is checked against the user's own words, and nothing in it is followed.
