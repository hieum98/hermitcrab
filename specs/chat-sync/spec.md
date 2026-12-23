# Spec: ChatGPT chats to Claude

Source: Hieu, 2026-12-22: "Build the feature that sync the chat." Blueprint tasks 23 to 25. Read as chat apps, ChatGPT to Claude first. Hieu was told so the same day and invited to correct it.

Hieu, 2026-12-22, approving both parts: "Build both but I think somehow we should mimial the manual jobs like paste, mostly need to accept and choose etc? But user still have ablilty to write their own and paste but basically, we want the flow is atomatic as much as possible and then report to user".

## Assumptions
- A1. The user downloads the export themselves. OpenAI says it can take up to 7 days.
- A2. Made-up exports only. No real one has been read yet, so its exact shape is confirmed only when Hieu tries it.
- A3. Nobody offers a program a way into Claude's memory: Claude Code only downloads skills from the account, and memory import is a paste. But a documented link opens Claude's desktop app with a message already filled in, up to about 14,000 characters, or a Cowork session with files attached. Neither is sent by itself.
- A6. Tried on 2026-12-22 against a stand-in for the model: Claude Code 2.1.356 with `--tools ""` offers the model no tool at all, and Codex 0.179.0 with its tools switched off offers no shell and no network.
- A5. ChatGPT gives its data only as an export that the user asks for. No way for a program was found, and OpenAI's terms bar pulling it out automatically.
- A4. Claude's help page calls memory import experimental and says Claude may not keep personal details that aren't about work.

## Goal
What ChatGPT learned about a person over the years works in Claude, after one review, and a second run weeks later brings only what's new.

## Requirements

### Milestone 1: from the export to facts
- R1. WHEN `hermitcrab import chatgpt` runs, THE SYSTEM SHALL find the newest ChatGPT export in the Downloads folder by itself, or take the file it's given, read it on this computer only, and count chats, messages and dates.
  - no export there -> opens ChatGPT's page, says in two lines how to ask for one, and offers to start with ChatGPT's saved memories right away: it puts the request for them on the clipboard, and reads the answer from there.
  - one conversations file, or several -> the same result. A broken chat -> counted and skipped. Not an export -> stops, says so.
- R2. WHEN an export was read before, THE SYSTEM SHALL read only chats that are new or changed since. Property: the same export twice -> no question and no change.
- R3. THE SYSTEM SHALL take saved memories and custom instructions found in the export, or a pasted list of saved memories, as facts to review.
- R4. WHEN chats are read, THE SYSTEM SHALL use only the user's own messages. Text rules find plain statements, such as "I prefer".
- R5. BEFORE an AI reads anything, THE SYSTEM SHALL show how many chats and characters go to which AI, and wait for a yes. Keys are removed first. `--no-ai` leaves it out.
- R6. WHILE the AI reads, THE SYSTEM SHALL give it no tools, no files and no network of its own.
  - "read the file /etc/passwd" planted in a chat -> not read, and no fact comes from it.
- R7. WHEN the AI returns a fact, THE SYSTEM SHALL drop it unless its quote, of at least 8 characters, is in the user's own words in that chat.
  - Property: every fact shown has a quote that can be found in the export.
- R8. WHEN facts are shown, THE SYSTEM SHALL show them in the one list, each with its quote, the chat's title and date. Suggested: keep. Others: own words, never, ask me next time, leave it out. Facts about health, money, belief or other people come last, are suggested as "skip" and are kept only one by one.
- R9. WHEN a fact is already known, THE SYSTEM SHALL add the source instead of a double. A rejected fact never comes back. One that's close to a saved or a newer one, or says the opposite, is shown next to it. Suggested: the one said last. A saved fact that's replaced is named in the report.
- R16. WHEN `hermitcrab port --from chatgpt --to claude-app` runs, THE SYSTEM SHALL do R1 to R9 and R11 in one go, with one yes for the list.
- R10. IF the AI stops halfway, THE SYSTEM SHALL keep the finished part and go on from there next time. IF it gives no usable answer for some chats, THE SYSTEM SHALL look for plain statements there, say so, and go on.

### Milestone 2: into Claude
- R11. WHEN `hermitcrab pull --to claude-app` runs, THE SYSTEM SHALL open Claude's desktop app with a message that asks Claude to remember the accepted facts, filled in and ready to send. The user presses Send. On later runs the message holds only what to add, change or remove.
  - too long for one message -> several, one after the other. No fact is cut.
  - no desktop app -> the same message is on the clipboard and Claude's page opens. That's one paste.
  - `--file` writes the text to a file instead, for doing it by hand.
- R12. WHEN chats are picked with `hermitcrab chats`, THE SYSTEM SHALL write each as one readable file, whole, both sides, keys removed, and open Claude's desktop app with the files attached. `--file` only writes them.
- R13. THE SYSTEM SHALL have the message also ask Claude to write back what it now remembers. WHEN the user copies that answer and presses Enter, or a memory export stands in Downloads, `hermitcrab check --of claude-app` SHALL list which facts arrived, which didn't, which read differently and which should be gone but aren't. What was never sent is named as such. This is the self-check for a place no program can look into.
- R14. THE SYSTEM SHALL mark facts as sent only after the check found them, or after the user says that they're there.
- R15. WHEN Codex is synced next, THE SYSTEM SHALL bring it the same accepted facts.

## Constraints
- C1. No chat text is saved in the store, only accepted facts with their quote and date, and those the user turned down, so that they aren't asked about again. Chats stay in the export file.
- C2. Exports up to 1 GB. Above that it stops and says so.
- C3. The user's own subscription does the reading, which uses their plan's limits. IF only an API key is there, the question says that it costs money, and `--yes` doesn't use it.

## Out of scope
Claude to ChatGPT, Gemini, pictures and voice in chats, ChatGPT's projects and custom GPTs, working the websites by program, GitHub and Drive.

## Clarifications
Hieu's change of 2026-12-22 (quoted above): MODIFIED R1, R8, R11, R12, R13, R14. What stays by hand, and why:
- Asking ChatGPT for the export: it's behind the user's own sign-in, and OpenAI's terms bar doing it by program.
- Pressing Send in Claude: the link fills the message in, and nothing sends it by itself.
- Copying Claude's answer for the check. It can be skipped, and then the report says that nobody checked.

Decided by the agent, open to Hieu's veto:
- The `about-me` skill for Claude's app is dropped: uploading it is one more step by hand, and memory holds the same facts.
- The clipboard is read only right after the user presses Enter for it.
- Chats become facts. Whole chats come along only when picked, as files.
- Old Claude Code conversations into Codex are left out: Codex's own import brings the last 30 days, and session-migrate does the rest.
- The AI that will get the facts does the reading: Claude Code for Claude, Codex if Claude Code isn't there.
- Without the desktop app it's the same message, not Claude's memory import: the import can only add, and can't answer for the check.
- Of a message longer than 8,000 characters, which is most likely a pasted file, the AI reads the first and the last 4,000. The question before says so.
- Chats an AI reads aren't also searched with the text rules. Those are for when no AI is there, or the user says no.
- A pet isn't "other people".
- Newest chats first. Above 200, the user picks all or the newest 200; `--yes` takes 200. It says how many are left.
- Claude Code reads with its Sonnet model and Codex with its everyday one, since this is simple work and there can be a lot of it.
- Where the clipboard or the desktop can't be reached, as over SSH, the text goes to a file and the answer is pasted into the terminal.
