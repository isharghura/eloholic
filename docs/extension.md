# The browser extension

Adds a **Review on Eloholic** button to chess.com and lichess game pages. Click it and the game opens in Eloholic's review in a new tab: every move labelled, free, no daily limit.

## Install it

**Chrome, Edge, Brave, Arc:** install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/eloholic-free-game-review/joehbcodkbligdciahnpjjnkaiehefnm).

**Firefox:** it isn't in Firefox Add-ons yet, so load it from this repo:
1. Download or clone this repo.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and pick `extension/manifest.json`. Firefox removes temporary add-ons when it restarts.

To run a copy you've changed in Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension` folder.

## Where the button shows

- chess.com: any game page, such as `chess.com/game/live/…`, `chess.com/game/daily/…` or a Game Review (`chess.com/analysis/game/live/…`). It doesn't show on the page where you're playing (`/play/online`); open the game from your archive, or from the game-over box, and it's there.
- chess.com, against a bot: the same pages (`chess.com/game/computer/…`), once the game is over.
- lichess: game pages (`lichess.org/game/<game id>`, and the older `lichess.org/<game id>`).
- The × hides it for that game.

## What it does with your data

Nothing until you click. The button reads the page's address and, on chess.com, the two usernames next to the board. Clicking opens `eloholic.com/open#site=<site>&id=<game id>&players=<names>` in a new tab. Everything after the `#` stays in your browser: a browser doesn't send that part of an address when it asks for a page. Eloholic then fetches that one game from chess.com's or lichess's public API, in your browser. The game counts as yours (in your stats and Why you lost) only when one of its players is an account you've added to Eloholic.

chess.com's API leaves out games against its bots. For those the button reads the moves from the board and puts them after the `#` too.

Once the review is open it is a page of the site like any other, and the site's [usage counts](../README.md#privacy) apply. They carry no game ids, usernames or moves.

The extension asks for no permissions beyond running on chess.com and lichess.org, loads no code from anywhere, and has no settings or storage.

## Build a zip for the stores

```bash
npm run build:extension   # writes dist-extension/eloholic-extension-<version>.zip
```

The same zip goes to both stores. [The store listing](store-listing.md) has the text and answers for each form, and `docs/store` has the pictures.

- **Chrome Web Store**: [the listing](https://chromewebstore.google.com/detail/eloholic-free-game-review/joehbcodkbligdciahnpjjnkaiehefnm). An update is a new zip uploaded under Package in the developer dashboard, then Submit for review.
- **Firefox Add-ons**: free. The add-on id and its data declaration are set in `manifest.json` under `browser_specific_settings.gecko`. Firefox 140 or newer.

Bump `version` in `extension/manifest.json` for each upload.
