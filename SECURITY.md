# Security

## Reporting a problem

Please don't open a public issue for a security problem. Use [the private report form](https://github.com/isharghura/eloholic/security/advisories/new) instead: only the maintainer can read it. Say what you found, how to reproduce it, and what someone could do with it.

Eloholic is maintained by one person. You can expect a first reply within a week, and credit in the fix if you'd like it.

## What's covered

Only the latest version, which is what [eloholic.pages.dev](https://eloholic.pages.dev) runs. The parts most worth a look:

- **The coach bridge and MCP server** (`coach/`), which run on your computer and accept connections from the app.
- **Share links** (`src/share/`), which decode a game from the page's address.
- **The chess.com proxy** (`functions/` and `api/`), which should only forward player game-archive paths.
- **The browser extension** (`extension/`), which runs on chess.com and lichess pages.
- **Privacy**: any way a game, username or lichess token leaves the browser when it shouldn't.

Problems in Stockfish, Maia or another dependency are best reported to that project. If they affect Eloholic too, tell us as well.
