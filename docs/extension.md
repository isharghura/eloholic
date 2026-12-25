# The browser extension

Adds a **Review on Eloholic** button to chess.com and lichess game pages. Click it and the game opens in Eloholic's review in a new tab: every move labelled, free, no daily limit.

## Install it

It isn't in the Chrome Web Store or Firefox Add-ons yet, so for now load it from this repo:

**Chrome, Edge, Brave, Arc**
1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `extension` folder.

**Firefox**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `extension/manifest.json`. Firefox removes temporary add-ons when it restarts.

## Where the button shows

- chess.com: any game page, such as `chess.com/game/live/…`, `chess.com/game/daily/…` or a Game Review (`chess.com/analysis/game/live/…`). It doesn't show on the page where you're playing (`/play/online`); open the game from your archive, or from the game-over box, and it's there.
- chess.com, against a bot: the same pages (`chess.com/game/computer/…`), once the game is over.
- lichess: game pages (`lichess.org/<game id>`).
- The × hides it for that game.

## What it does with your data

Nothing until you click. The button reads the page's address and, on chess.com, the two usernames next to the board. Clicking opens `eloholic.pages.dev/open/<site>/<game id>?players=<names>`; Eloholic then fetches that one game from chess.com's or lichess's public API, in your browser. The game counts as yours (in your stats and Things to work on) only when one of its players is an account you've added to Eloholic.

chess.com's API leaves out games against its bots. For those the button reads the moves from the board and puts them in the link after a `#`, a part that browsers don't send to any server.

The extension asks for no permissions beyond running on chess.com and lichess.org.

## Build a zip for the stores

```bash
npm run build:extension   # writes dist-extension/eloholic-extension-<version>.zip
```

- **Chrome Web Store**: a developer account costs a one-time $5. Upload the zip, add the 128 px icon, a 1280×800 screenshot and the privacy answers above ("does not collect user data").
- **Firefox Add-ons**: free. Upload the same zip; the add-on id is set in `manifest.json` (`browser_specific_settings.gecko.id`).

Bump `version` in `extension/manifest.json` for each upload.
