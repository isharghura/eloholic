# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Run it

```bash
npm install      # also copies the engines and builds the opening book
npm run dev      # http://localhost:5173
```

Node 24 (see `.node-version`).

## Where things are

| Path | What |
| --- | --- |
| `src/engine/` | UCI wrapper around the Stockfish web worker, lichess cloud eval and tablebase clients |
| `src/analysis/` | Win%, accuracy, classification (`thresholds.ts` holds every tunable number), sacrifice detection, coach text, review pipeline, background batch reviews |
| `src/maia/` | Maia-3 input/output encoding, onnxruntime-web worker, model download and cache |
| `src/import/` | chess.com and lichess importers, PGN helpers |
| `src/stats/` | Pure stats functions |
| `src/play/` | The Maia bot: move sampling, think time, results and saved games |
| `src/puzzles/` | Puzzle generation from your games, lichess opening puzzles |
| `src/db/` | Dexie (IndexedDB) schema, export and import |
| `src/coach/`, `coach/` | Coach client and board tools in the app; the local bridge and MCP server that run Claude Code |

## Before you open a pull request

```bash
npm run lint
npm test         # unit tests + a Stockfish end-to-end test
npm run build
```

CI runs the same three commands on every pull request.

## Changing move labels or accuracy

Move classification lives in `src/analysis/` and every tunable number is in `src/analysis/thresholds.ts`. Labels are easy to make worse by eye, so a change there should say what it does to the benchmarks:

- `npm run bench:classify` compares labels with chess.com's on labelled games (it needs the label data, which is not in the repo; ask in an issue).
- `npm run bench:accuracy` compares accuracy and prints brilliants per game.

## Style

- Keep pull requests small and about one thing.
- UI copy is plain and short: no all-caps labels, no em dashes, no decorative icons.
- Colours come from the CSS tokens in `src/index.css`. Text in a move-class colour uses `CLASS_META[c].ink`.
- Nothing personal leaves the browser: games, usernames and moves stay in IndexedDB, and analytics events never carry them (see `src/lib/analytics.ts`).

## Being decent

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Security problems go through the [private form](SECURITY.md), not a public issue.

## License

By contributing you agree that your work is released under the project's license, AGPL-3.0-or-later.
