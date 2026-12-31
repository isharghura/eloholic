<p align="center"><img src="public/favicon.svg" width="72" alt="Eloholic logo: a beer mug with a knight in it"></p>

<h1 align="center">Eloholic</h1>

<p align="center"><b>Free chess game review. Every move classified, no account, no daily limit.</b></p>

<p align="center">
  <a href="https://eloholic.com"><b>Open the app</b></a> &nbsp;&nbsp;
  <a href="docs/features.md">Features</a> &nbsp;&nbsp;
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <a href="https://github.com/isharghura/eloholic/actions/workflows/ci.yml"><img src="https://github.com/isharghura/eloholic/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="License: AGPL-3.0"></a>
</p>

![A guided review of Morphy's Opera Game: it stops on the inaccuracy b5, the better move Na6 is found on a second try, and the game goes on to the brilliant Nxb5](docs/screenshots/guided-review.gif)

## Why

chess.com's Game Review is great, and you get one a day for free. lichess is free but only marks inaccuracies, mistakes and blunders. Eloholic gives you the full review, as often as you like:

- **Every move labelled**, Brilliant to Blunder, tuned against hundreds of games labelled by chess.com. See [how close it gets](docs/labels.md).
- **Stockfish 19 in your browser.** No server analyses your games, so there's nothing to pay for and nothing to rate-limit.
- **Your games are stored on your device.** No account, no sign-up; they live in your browser.

## What you get

- **Import by username** from chess.com or lichess, or paste a PGN. New games sync when you open the app. chess.com doesn't share games against its bots, so paste those or use the extension.
- **Guided review** that plays through the game and stops on your mistakes, so you can retry them.
- **Accuracy and an estimated game rating** for both sides, an eval graph and key moments.
- **Human moves (Maia)**: what players at your rating actually play in each position, so you can tell a hard-to-find move from a careless one.
- **Puzzles** from your own mistakes, with spaced repetition, and more at your level when you run out.
- **Stats**: openings, time management, where your mistakes happen, and your week at a glance.
- **Play on from any position** in a review against a human-like bot at your level. It makes the mistakes real players make.
- **Talk it over with any AI chat**: one tap copies the game and its review, ready to paste.
- **A browser extension** that adds Review on Eloholic to your chess.com and lichess games. Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/eloholic-free-game-review/joehbcodkbligdciahnpjjnkaiehefnm), or see [the extension](docs/extension.md) for Firefox.

See [everything it does](docs/features.md).

<p align="center">
  <img src="docs/screenshots/summary.png" width="64%" alt="Game summary: accuracy 96.5 against 70.6, how many moves of each class each side played, and three key moments">
  <img src="docs/screenshots/phone.png" width="27%" alt="The review on a phone, stopped on an inaccuracy, with Retry, Best move and Continue">
</p>

<p align="center">
  <img src="docs/screenshots/games.png" width="92%" alt="The game list: a row for each game with the time control, both players and their ratings, the result, both accuracies, the number of moves and the date">
</p>

## Privacy

Your games, reviews and stats are stored in your browser (IndexedDB), not on a server of ours. There's no account. Some features do need other sites:

- **Importing** asks chess.com or lichess for the username you type. If your browser can't reach chess.com directly, the request goes through [a small proxy](functions/api/chesscom/%5B%5Bpath%5D%5D.ts) on this site.
- **Lichess puzzles** are fetched from lichess, and the **Maia models** are downloaded from Hugging Face.

The site counts anonymous usage with PostHog, with no cookies. The counts carry no game ids, usernames or moves. Browsers set to Do Not Track send nothing, and you can turn the counts off in Settings, under Data. See [`src/lib/analytics.ts`](src/lib/analytics.ts).

## Run it yourself

```bash
npm install      # also copies the engines and builds the opening book
npm run dev      # http://localhost:5173
npm test
```

It's a static site plus one small proxy function, and it runs on Cloudflare Pages' free plan. See [deploying your own copy](docs/deploying.md).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) gets you from a clone to a first pull request, and the [good first issues](https://github.com/isharghura/eloholic/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) say which files to change and how to check the result.

Thanks to [Harshvardhan10012](https://github.com/Harshvardhan10012), [Sharaf-Ahmed-Dev](https://github.com/Sharaf-Ahmed-Dev), [ysfce](https://github.com/ysfce), [moaedsamer](https://github.com/moaedsamer), [sandaani](https://github.com/sandaani) and [blazze-dev](https://github.com/blazze-dev) for their pull requests.

If Eloholic is useful to you, a star helps other players find it.

Eloholic is free and has no ads. If you want to help pay for the domain, you can [give on Ko-fi](https://ko-fi.com/isharghura) or [sponsor it on GitHub](https://github.com/sponsors/isharghura).

## License

AGPL-3.0-or-later. See [CREDITS.md](CREDITS.md) for third-party code, data, piece sets and sounds.
