# How Eloholic labels moves

Eloholic gives every move a label, from Brilliant to Blunder. This page says what each label means here, and where labels can be off.

## What each label means

Each position gets a score from Stockfish, which is turned into winning chances from 0% to 100%. A move's loss is the winning chances with best play before it, less the winning chances after it.

The curve is steeper for stronger players, so the same slip costs a 2400 more than a 900.

| Label | When |
|---|---|
| Brilliant | A sacrifice of two points of material or more that is the best move, or within 5% of it, and leaves you at 45% or better. Not when another move was already winning by eight pawns. |
| Great | The engine's first choice, when the next best move is at least 10% worse and doesn't win as well. |
| Best | The engine's first choice. |
| Excellent | Loses up to 2.5%. |
| Good | Loses up to 5%. |
| Book | A position from master games in the opening book. A game from chess.com also says where chess.com's own book ends in it, and Book ends there too. |
| Inaccuracy | Loses up to 10%. |
| Mistake | Loses more than 10%. |
| Miss | The opponent's last move lost 10% or more and this move gave it back. Also a missed mate in one or two. |
| Blunder | A mistake of over 25% that also loses material within the next few moves, or allows a forced mate. Any loss over 60%. |
| Forced | The only legal move. |

Smaller rules sit on top of these. Some examples:

- A recapture, a capture that just wins material, checkmate, or a move the position leaves no choice about is Best, not Great.
- With a forced mate on the board, the label goes by how many moves the mate got slower.
- In a level ending, every move that keeps it level is Best.
- Small slips in a game that is already won or lost get a kinder label.

Every number is in [`src/analysis/thresholds.ts`](../src/analysis/thresholds.ts). The rules are in [`src/analysis/classify.ts`](../src/analysis/classify.ts).

## Where labels can be off

**Other sites will differ.** chess.com doesn't publish its rules, and it scores positions with its own engine on its servers. Eloholic runs a small Stockfish in your browser. Expect some moves to get a different label in chess.com's Game Review.

**The fine labels are close calls.** Excellent and Good are two and a half points of winning chances apart, so a small change in the engine's score can move a label from one to the other.

**The rules are written by hand.** No trained model picks the labels. Each rule has to be something a person can read.

## If a label looks wrong

[Open a move label issue](https://github.com/isharghura/eloholic/issues/new?template=move-label.yml) with the game, the move, and the label you expected. One move won't change a rule, but a pattern across games does.

To change a rule yourself, see [Changing move labels or accuracy](../CONTRIBUTING.md#changing-move-labels-or-accuracy).
