# The coach

Three ways to get coaching on a game, from no setup to the most hands-on:

- **Any AI chat (ChatGPT, Gemini, Claude…).** In a game's **Coach** tab, press **Copy this game for any AI chat** and paste it in. You get the game, its review, the key moments and the PGN in one prompt. Nothing to install.
- **Your own agent.** Add Eloholic's MCP server to Codex, Gemini CLI, OpenCode, Cursor, Claude Code or any agent that speaks MCP, then talk to the agent: "open my last loss and show me where it went wrong". It finds your games, opens them in the browser, reads their reviews and draws on the board while you watch.
- **Chat in the app with Claude Code.** `npm run coach` runs Claude Code behind the Coach tab, on your own Claude plan. No API key.

The last two run on your computer, so they need this repo cloned (`npm install`) and Node 22.18 or newer, which runs the TypeScript directly. Safari may block a page from talking to `127.0.0.1`; use Chrome or Firefox. Both work with the official site too.

## Use your own agent

The server is `coach/board-mcp.ts`, started as `node /absolute/path/to/eloholic/coach/board-mcp.ts`. `npm run coach` prints the exact command for your checkout. Name it `eloholic` and add it to your agent:

**Claude Code**
```bash
claude mcp add --transport stdio --scope user eloholic -- node /path/to/eloholic/coach/board-mcp.ts
```

**Codex CLI**
```bash
codex mcp add eloholic -- node /path/to/eloholic/coach/board-mcp.ts
```
or in `~/.codex/config.toml`:
```toml
[mcp_servers.eloholic]
command = "node"
args = ["/path/to/eloholic/coach/board-mcp.ts"]
```

**Gemini CLI**
```bash
gemini mcp add --scope user eloholic node /path/to/eloholic/coach/board-mcp.ts
```
Gemini CLI only starts local MCP servers in folders you trust (`gemini trust`), and asks before each tool call unless you add `--trust`.

**OpenCode**, in `~/.config/opencode/opencode.json`:
```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "eloholic": { "type": "local", "command": ["node", "/path/to/eloholic/coach/board-mcp.ts"], "enabled": true }
  }
}
```

**Cursor** (`~/.cursor/mcp.json`), **Claude Desktop** (`claude_desktop_config.json`) and most other clients:
```json
{
  "mcpServers": {
    "eloholic": { "type": "stdio", "command": "node", "args": ["/path/to/eloholic/coach/board-mcp.ts"] }
  }
}
```
VS Code uses the same entry under `"servers"` instead of `"mcpServers"`, in `.vscode/mcp.json`.

Use absolute paths. If `node` comes from nvm or another version manager, your agent may not find it: give the full path to `node` too.

The first time you ask, the agent gets a pairing code from the app's tools and gives it to you. Open any game in Eloholic, choose the **Coach** tab and paste the code. The app remembers it and stays connected on every page.

The tools: `list_games`, `open_game`, `get_review`, `get_state`, `goto_ply`, `draw`, `play_line`, `analyse` (Stockfish in your browser), `human_moves` (Maia), `get_profile` and `say` (a note in the Coach tab). The server also gives the agent instructions on how to coach with them. They only touch the app: what else your agent can do on your computer is up to the agent and its own permissions.

## Chat in the app with Claude Code

1. Install [Claude Code](https://claude.com/claude-code) and log in once (`claude`, then follow the prompts).
2. In this folder run:
   ```bash
   npm run coach
   ```
   It prints a pairing code.
3. Open a game review, choose the **Coach** tab and paste the code.

Each question runs `claude -p` with **no built-in tools** (no shell, no files) and only the board tools above. Your own Claude Code settings, hooks and plugins are not loaded. If `ANTHROPIC_API_KEY` is set, the coach removes it, so it always uses your subscription.

## How it works

The app connects to a small relay on `127.0.0.1:7317` (`coach/relay.ts`) over a WebSocket, after you pair it with a code. Board tool calls go through the relay to the app, which runs them in the page. `npm run coach` starts the relay. Your agent's MCP server starts it too when none is running, so the agent needs nothing else. When the relay is already running, other copies of the server go through it, and if it stops one of them takes over. Pages on `localhost` and the official site may connect; anything else needs `COACH_ORIGINS`.

It's meant for you, on your machine. Each person runs their own coach with their own login.

Options (environment variables, for `npm run coach` or your agent's MCP server):

| Variable | Default | What |
| --- | --- | --- |
| `COACH_ORIGINS` | – | Extra sites allowed to connect, comma-separated, e.g. `https://my-copy.pages.dev`. Pages on `localhost` and the official site are always allowed. |
| `COACH_MODEL` | Claude Code's default | Model alias for the in-app chat, e.g. `sonnet` for faster replies |
| `COACH_PORT` | `7317` | Port (the app expects 7317) |
| `COACH_HOME` | `~/.config/eloholic` | Where the pairing code and chat sessions are kept |
