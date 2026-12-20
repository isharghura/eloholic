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
  brilliantMaxAlternativeCp: 500,
  /** Great: best move whose alternative is at least this much worse... */
  greatGap: 0.1,
  /** ...and that leaves the mover at least this well off. */
  greatMinWinAfter: 0.4,
  /** Miss: opponent's previous move lost at least this much... */
  missOpponentLoss: 0.1,
  /** ...and the mover gave some of it back: at least this much... */
  missLoss: 0.1,
  /** ...and no more than the opponent's loss plus this (beyond that it's a plain mistake or blunder). */
  missGiveBack: 0.15,
  /** Miss: passing up a forced mate in this many moves or fewer. */
  missMateIn: 2,
} as const
