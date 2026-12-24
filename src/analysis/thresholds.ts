/**
 * Every tunable number used by move classification, in one place.
 * Losses are in expected points (0–1, i.e. win% / 100) from the mover's view, on
 * the win-chance curve for the mover's rating (ratingScale in winChance.ts).
 * Fitted to chess.com's labels on half the benchmark games and confirmed on the
 * other half (npm run bench:classify).
 */
export const THRESHOLDS = {
  /** Upper bounds of each loss band. */
  excellent: 0.03,
  good: 0.05,
  /**
   * Tried 2026-12-21 (742 games, base 15827 agreed): 0.08 "agrees" more (15917),
   * but only on the events sets, which don't record inaccuracies. There it
   * adds about 3 wrong mistakes for every right one, and both fully labelled
   * sets get worse (titled 11934 → 11864). The plain curve here, as #84 did for
   * blunders, loses 569. In losing positions (mover's best under −250 cp)
   * chess.com marks about 10% of moves as mistakes whatever our loss says, so
   * no curve fits it: the best one still gives more wrong mistakes than right.
   */
  inaccuracy: 0.1,
  /**
   * Blunder: a mistake that loses more than this on the plain curve, whatever the
   * mover's rating. On the rating-scaled curve (0.25, before) strong players got
   * twice as many blunders as chess.com gives them: 0.30 on the plain curve
   * matches chess.com's blunder/mistake split on 82% of moves where both say one
   * of the two (78% before), and no worse in any rating band.
   */
  blunder: 0.3,
  /**
   * A mistake that loses at least this on the mover's own curve and leaves this much
   * material hanging (offeredMaterial) is a blunder too. chess.com said so for 33 of 43.
   */
  hangingLoss: 0.3,
  hangingMaterial: 2,
  /**
   * A mistake that still leaves the mover at least this well off is an inaccuracy when it
   * loses less than this: chess.com called only 23 of 124 such moves a mistake or a blunder.
   */
  aheadWin: 0.7,
  aheadMistake: 0.125,
  /**
   * With at least this left after the move the game is still as good as won, and what would be
   * a good move or an inaccuracy is excellent for a player rated at least this. chess.com said
   * so for 146 of 193. There were too few by weaker players to tell.
   */
  wonWin: 0.9,
  wonExcellentRating: 2000,
  /**
   * A move the engine scores the same as its own choice is best only if it was the engine's
   * second choice and the player is rated at least this. chess.com called 434 of 829 of those
   * best. When it wasn't one of the engine's top two that was 549 of 1,498, and for weaker
   * players 36 of 116. Most of the others were excellent.
   */
  tieBestRating: 2000,
  /**
   * Brilliant: near-best move (losing at most this much) that offers at least
   * this much material (offeredMaterial). 0.05 rather than 0.02: at review depth
   * the engine often ranks chess.com's brilliant sacrifices just below best.
   */
  brilliantMaxLoss: 0.05,
  brilliantMinSacrifice: 2,
  /** Brilliant: mover must not be worse than this afterwards. */
  brilliantMinWinAfter: 0.45,
  /**
   * Brilliant: skip when another move already left the mover this far ahead, in
   * centipawns (unless the sacrifice forces mate): it wasn't needed to win.
   */
  brilliantMaxAlternativeCp: 800,
  /**
   * Great: best move whose alternative is at least this much worse... (0.08 and
   * 0.09 tried 2026-12-21: within ±10 moves of 0.1 on 742 games, no better.)
   */
  greatGap: 0.1,
  /** ...and that leaves the mover at least this well off. */
  greatMinWinAfter: 0.4,
  /**
   * Great: not when the second-best move leaves the mover at least this well off
   * too. With another way to win on the board, finding the best one wasn't critical:
   * chess.com called 9 of 61 such moves great in 500 titled games.
   */
  greatMaxSecond: 0.8,
  /**
   * ...and lower still when the opponent's last move lost less than this: with nothing to
   * punish, a second move this good is enough. chess.com called 36 of 104 such moves great.
   */
  greatQuietLoss: 0.05,
  greatMaxSecondQuiet: 0.7,
  /**
   * Great: not for a player rated at least this whose move just wins material
   * (captureGain): taking it is the obvious move, and chess.com calls it best.
   * Of 699 such captures we called great, it agreed with 114, much the same at
   * every rating above this; below it, with 50 of 91.
   */
  greatWinsMaterialRating: 1000,
  /**
   * Great: not for a player rated below this who just moves an attacked piece to safety
   * (plainRetreat) when the opponent's last move wasn't a slip (greatQuietLoss): it is the
   * obvious move. chess.com called 4 of 23 such moves great, against 103 of 180 above this.
   */
  greatRetreatRating: 2000,
  /** Miss: opponent's previous move lost at least this much... */
  missOpponentLoss: 0.1,
  /** ...and the mover gave some of it back: at least this much... */
  missLoss: 0.1,
  /** ...and no more than the opponent's loss plus this (beyond that it's a plain mistake or blunder). */
  missGiveBack: 0.15,
  /**
   * ...and the best move would have left the mover at least this well off. Someone
   * still losing whatever they play had no chance to miss: chess.com calls it a
   * mistake. Below this it agreed with 16 of our 184 misses, and above it with most.
   */
  missMinBest: 0.35,
  /** Miss: letting go of a forced mate in this many moves or fewer, however good the position still is. */
  missMateIn: 2,
  /** The same for a strong player: chess.com lets a club player off a mate in 3 when the win is still easy. */
  missMateInStrong: 3,
  missMateStrongRating: 2000,
  /** A longer mate let go is a miss too, unless it leaves the mover at least this far ahead (then it's good). */
  missMateStillWinningCp: 230,
  /**
   * Letting the opponent force mate in this many moves or fewer is a mistake at least,
   * however lost the position already was. chess.com says so for 63 of 68 such moves,
   * and for 1 of 22 that allow mate in 4. Allowing a longer mate is good at best: of 201 such
   * moves that lost too little to matter, it called 106 good and 40 excellent.
   */
  mistakeMateIn: 3,
  /**
   * With this little left after the move, a good move is excellent for a player rated at
   * least this: nothing much was at stake. chess.com called 161 of 285 such moves
   * excellent and 25 good.
   */
  lostExcellentWin: 0.1,
  lostExcellentRating: 1000,
  /**
   * In a losing position (at most this left), a strong player's inaccuracy that loses
   * less than this is good. Between 1000 and 2200, chess.com keeps as many of these as
   * it drops.
   */
  losingGoodWin: 0.2,
  losingGoodLoss: 0.07,
  losingGoodRating: 2200,
  /**
   * In a level ending (from this move on, the best move within this many centipawns of
   * equal), an excellent move that loses at most this much is best: chess.com called 47 of
   * 63 such moves best and 12 excellent. Nearly all of them are strong players' moves.
   */
  levelEndingMove: 31,
  levelEndingCp: 10,
  levelEndingLoss: 0.005,
  /** Still mating, but this many moves slower at most is excellent, by the length of the mate (1 to 4; any for longer ones). */
  mateSlowerExcellent: [1, 1, 2, 4],
} as const
