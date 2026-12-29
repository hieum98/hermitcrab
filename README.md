# Hermitcrab

Move your AI setup and memory from one AI to another.

You taught Claude Code how you work: instructions, skills, servers, and what it remembers about you and your projects. Hermitcrab brings all of that to Codex. It can also find facts about you in a ChatGPT export and bring them to Claude or Codex.

You see every change first and accept it with one key. Your Claude Code files are never changed, and one command takes everything back.

## What moves

| From Claude Code | In Codex |
|---|---|
| `~/.claude/CLAUDE.md`, rules and the files they pull in | `~/.codex/AGENTS.md` |
| Skills, with all their files | `~/.agents/skills/` |
| Commands | Skills with the same name |
| Subagents | `~/.codex/agents/` |
| MCP servers | `~/.codex/config.toml`, with key names only |
| Memory about you | `AGENTS.md` and a skill called `about-me` |
| Memory about a project | `about-me`, under that project |
| A project's `CLAUDE.md` | An `AGENTS.md` link beside it |

A line that only makes sense in Claude Code, such as "use a Sonnet subagent", gets a suggested fix for Codex. Memory is kept word for word.

Hooks, permissions, plugins and the skills of your Claude account stay behind. The report lists them, so you know what is missing.

## Try it

You need Node 24.15 or a newer 24, or Node 26 and up. Hermitcrab is not on npm yet, so run it from a clone of this repository:

```
npm ci --ignore-scripts
npm run build
node dist/cli/main.js port --from claude-code --to codex --dry-run
```

`--dry-run` only shows what would happen. Leave it out when you are ready. You then get the same list and one question.

Here is a shortened example:

```
New in your setup:
  1  CLAUDE.md
  2  skill release-notes
  3  servers: docs

New in memory:
  4  "Prefers tables over long lists."
  5  "Prices are stored in cents." (only in work-shop)

Doesn't fit Codex:
  6  CLAUDE.md  -> use gpt-6-luna
      - - Search the web with a Sonnet subagent.
      + - Search the web with a `gpt-6-luna` subagent.
      Codex doesn't have Sonnet.

Projects without an AGENTS.md:
  7  ~/work/shop/AGENTS.md
      would be a link to CLAUDE.md
```

After writing, Hermitcrab asks Codex what it loaded and reports the result. To go back, run `node dist/cli/main.js undo`.

If you want the short command `hermitcrab`, run `npm link` in the clone.

## Commands

| Command | What it does |
|---|---|
| `port --from claude-code --to codex` | Collects, saves and writes in one go |
| `push` | Only collects, and saves what you accept |
| `pull --to codex` | Only writes what is saved |
| `status` | Shows what changed, and writes nothing |
| `check` | Looks at what arrived in Codex, and for lines that don't fit it |
| `undo` | Takes back the last pull |
| `import chatgpt` | Finds facts about you in a ChatGPT export |
| `pull --to claude-app` | Opens Claude's desktop app with a message that holds your facts |
| `chats` | Brings whole ChatGPT chats to Claude, as files |

Run any of them again later and you only see what is new. Every command that writes has `--dry-run` and `--yes`.

## Your data

- **Everything is saved on your computer**, in `~/.local/share/hermitcrab` on Linux. Only your user can read it. There is no account and no server.
- **Key values are never collected.** Hermitcrab saves only their names and tells you which ones Codex needs. A line of memory that looks like it holds a key is held back.
- **Backups:** before it changes a file in `~/.codex` or `~/.agents`, Hermitcrab keeps a copy for `undo`. If that file already had a key in it, so does the copy.
- **In your projects** it only creates the `AGENTS.md` link, and only where there is none. It never runs git there.
- **When an AI reads your text:** if you are signed in to Codex, Codex reads its new instructions once and names lines it can't follow. For a ChatGPT export, Hermitcrab first tells you which AI would read how much, and waits for your yes. `--no-ai` turns both off.

## Where it stands

This is an early version. It is tested on Linux with Node 24 and Codex 0.180.0. The code has paths for macOS and Windows, but nobody has tried it there yet. A sync through GitHub or Google Drive is planned and not built.

Before you trust it with your own setup, please start with `--dry-run`.

## Working on the code

```
npm ci --ignore-scripts
npm run typecheck
npm test
```

The tests use made-up files only and never touch your own setup. A full run takes about three minutes on four cores.

The folders in `test/` follow those in `src/`. Each feature has a folder in `specs/` with its requirements, plan and log. `src/core` has no dependency besides `zod` and never touches a file.

## License

MIT, see [LICENSE](LICENSE). The ChatGPT export reader is based on [foxpack](https://github.com/itsryanarmani/foxpack), see [NOTICE](NOTICE). The setup conversion uses [rulesync](https://www.npmjs.com/package/rulesync).
