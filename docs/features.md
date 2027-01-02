# Everything Eloholic does

- **Game review**:
  - Move classifications: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder.
  - Per-side accuracy and an estimated game rating.
  - Eval bar and a clickable eval graph.
  - Short coach notes ("hangs your knight on f6", "misses mate in 2").
    A note that leans on the engine's line is checked with a second, deeper search and only says what
    both searches show. On 276 notes from club and titled games, 95% of such claims held at depth 20
    (90% without the check, December 2026).
    A bad move of yours also names the opponent's best reply, with the score before and after, so no
    such note says the label alone (41% did on 106 club and low-rated games).
  - Orange arrows for the idea behind each move of the game: what it threatens, forks, protects or looks at. They come from the same checks as the notes.
  - **Playback speed**: Slow, Normal or Fast, in Settings. Until you choose, it's fast on a phone and normal on a computer.
  - **Tactics** under More detail: how many each side found, missed and allowed, and the pieces left hanging. It counts forks, pieces won, sacrifices and mates in 5 or fewer, each one once, and only when two searches agree. Each count opens its moves.
  - Key moments, **Retry mistakes**, live multi-line engine, and exploring variations on the board with undo and redo (Ctrl or Cmd+Z). A hint in a retry marks the piece to move.
- **Engines**:
  - Stockfish 19 Lite (multi- or single-threaded) or Full NNUE.
  - Depth presets: 12, 16, 20 or 24, or a custom depth.
  - MultiPV, threads and hash settings.
- **Human moves (Maia-3)**:
  - Shows what players of a given rating would actually play in the position, from CSSLab's human-move model running in your browser.
  - For the move just played: "38% of 1180-rated players would play Nxe5 here; the best move is found by 46%". This tells you whether a mistake was a common one, and how hard the right move was to find.
  - Ratings: the game's own, or any from 600 to 2800.
  - Model: Small (10.8 MB) or Large (45.8 MB), downloaded once on first use.
- **Any AI chat**: Copy for an AI chat, in the review's ⋯ menu, copies the game, its review and the position on the board as text to paste into ChatGPT, Gemini or any other.
- **Play a human-like bot**, from the Games page or from any position in a review:
  - **Play from here vs a bot**, in the review's ⋯ menu, plays on from the position on the board, side lines included. You take the side at the bottom, against a bot at your rating in that game. It's saved to your games only if you review it.
  - Pick a rating (600–2600) and the bot plays the moves real players at that rating tend to play, mistakes included. It samples from Maia-3's predictions.
  - Optional clock (1 min to 15|10), take-backs in untimed games, rematch.
  - Finished games from the start position are saved with clock data, one click from a full review. They don't count toward your stats.
- **Home**: your latest games, then today's puzzle and what costs you the most games. On a phone it lists as many games as fit on one screen.
- **Import**:
  - The first time, your newest game opens straight away and gets its review.
  - chess.com and lichess by username, with incremental sync.
  - Or paste a PGN, from the Games page.
- **Stats**, in five tabs. A phone opens on your rating and results, with Why you lost, Openings, Mistakes, Habits and Your week each a screen of its own:
  - **Overview**: rating history, results as each colour, the two findings most worth knowing, and your week against the last one (with a picture to share).
  - **Why you lost**: the move that decided each of your last 20 rated losses in one time control, sorted by reason: hung a piece, missed their threat, missed your chance, moved too fast, ran low on time, and so on. Each reason has one tip and the games it cost you, opening at the move. A lost game's review marks the same move in its key moments.
  - **Openings**: every opening you play in one list, with your score and which to keep or fix, judged from the ratings and where you stand after move 12. Open one for its variations, a puzzle or an explorer of your own moves. Beside it, the slips you repeat, each with a game to look at and a puzzle to practise.
  - **Mistakes**: how many in a typical game, in which phase, and your accuracy over time.
  - **Habits**: your playing style, your best days and hours, results against weaker and stronger players, how you lose, and time per move.
- **Puzzles**:
  - **My mistakes** come first: the positions where you went wrong in your own games, tactics and opening slips. Ones you miss come back the next day, then further and further apart.
  - **At my level**: one after another, for when no mistakes are ready or you have no games here yet. They're picked from lichess's public-domain database. Your puzzle rating starts at the rating you play at, and moves with every puzzle.
  - **Why it works**: each solution says what it wins ("forks the king and rook") and the idea behind it.
  - **My openings**: puzzles from lichess in the openings you play most.
  - **Daily puzzle**, and a streak of the days you did any puzzle.
  - Past puzzles with their answers, to look back on or try again.
  - Everything fits one screen, so nothing scrolls on a phone.
- **Look and feel**:
  - lichess-style board (Chessground) with 9 board themes and 12 piece sets.
  - Board and game sounds (wooden pieces, marimba for game events). Light and dark UI, keyboard navigation (← → ↑ ↓, `f` to flip, space to play the best move).
- **Compare with a friend**:
  - Import a friend's chess.com or lichess games; they're kept apart from yours.
  - Compare side by side: ratings on one chart, results, accuracy and error rates, game length, time per move, how games end.
  - Openings you share and the ones only one of you plays.
  - Your head-to-head record.
- **Share links**: one click copies a link to the review, opened at the current move. The game and its evaluations are compressed into the link's `#fragment` (under 1 KB for a typical game), so nothing is uploaded. The recipient sees exactly the same classifications without re-running the engine.
- **Data**: works offline once loaded, except for importing games, lichess puzzles and the first download of the Maia model. Backup export and import: one file with your games, reviews, puzzles, accounts and settings, to move to another browser. A lichess token is never put in it.
