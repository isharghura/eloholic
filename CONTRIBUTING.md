# Contributing

Thanks for helping. Bug reports, ideas and pull requests are all welcome, and you don't need to be good at chess.

## Run it

You need [Node 24](https://nodejs.org) and Git. No account, API key or database: everything runs in your browser.

```bash
git clone https://github.com/isharghura/eloholic.git
cd eloholic
npm install      # also copies the engines and builds the opening book
npm run dev      # http://localhost:5173
```

To get a game on the board, click **Open the full review** on the home page (it's Morphy's Opera Game), or import a chess.com or lichess username.

If something here doesn't work or doesn't make sense, that's a bug in this page. Please [open an issue](https://github.com/isharghura/eloholic/issues/new/choose).

## Your first pull request

1. **Pick an issue.** [Good first issues](https://github.com/isharghura/eloholic/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) name the files to change and how to check the result. Comment on the one you want so nobody doubles up. For a small fix with no issue, go straight to a pull request; for a new feature, open an issue first so we can agree on it.
2. **Fork the repo**, clone your fork, and make a branch: `git switch -c short-name`.
3. **Make the change**, with `npm run dev` open. The page updates as you save.
4. **Check it.** `npm run test:quick` takes a few seconds; run it as often as you like.
5. **Push and open a pull request.** Say what changed and how you checked it, with a screenshot if it's something you can see. A draft is fine if you want early feedback.

Stuck, or not sure where something lives? Ask on the issue.

## What it's built with

React and TypeScript, built with Vite and styled with Tailwind CSS. Stockfish runs as WebAssembly in a web worker, and Maia through onnxruntime-web. Games are stored in IndexedDB with Dexie, settings with Zustand. Tests use Vitest, linting uses oxlint.

## Where things are

| Path | What |
| --- | --- |
| `src/engine/` | UCI wrapper around the Stockfish web worker |
| `src/analysis/` | Win%, accuracy, classification (`thresholds.ts` holds every tunable number), sacrifice detection, coach text, review pipeline, background batch reviews |
| `src/maia/` | Maia-3 input/output encoding, onnxruntime-web worker, model download and cache |
| `src/import/` | chess.com and lichess importers, PGN helpers |
| `src/stats/` | Pure stats functions |
| `src/play/` | The Maia bot: move sampling, think time, results and saved games |
| `src/puzzles/` | Puzzles from your games, and at your level (the ones in `public/puzzles/`), lichess opening puzzles |
| `src/db/` | Dexie (IndexedDB) schema, export and import |
| `src/share/` | Review links, and a game as text for an AI chat |

## Before you open a pull request

```bash
npm run lint
npm test         # every test, including two slow ones (one runs Stockfish)
npm run build
```

CI runs the same three commands on every pull request. Lint prints some warnings that were there before you; only errors fail it.

## Changing move labels or accuracy

Move classification lives in `src/analysis/` and every tunable number is in `src/analysis/thresholds.ts`. Labels are easy to make worse by eye, so a change there should say what it does to the benchmarks:

- `npm run bench:classify` scores the labels on a set of labelled games (most of the data is not in the repo; ask in an issue).
- `npm run bench:accuracy` compares accuracy and prints brilliants per game.

[How Eloholic labels moves](docs/labels.md) has what each label means.

## Style

- Keep pull requests small and about one thing.
- UI copy is plain and short: no all-caps labels, no em dashes, no decorative icons.
- Colours come from the CSS tokens in `src/index.css`. Text in a move-class colour uses `CLASS_META[c].ink`.
- Nothing personal leaves the browser: games, usernames and moves stay in IndexedDB, and analytics events never carry them (see `src/lib/analytics.ts`).

## Being decent

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Security problems go through the [private form](SECURITY.md), not a public issue.

## License

By contributing you agree that your work is released under the project's license, AGPL-3.0-or-later.
