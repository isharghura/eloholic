import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { OPERA, QF5_GAME } from './fixtures'
import { formatGameRating, gameAccuracies, gameAccuracy, gameRating, moveAccuracy, moveScores, phaseAccuracy, phaseGrade, playedLike } from './accuracy'
import type { PositionEval } from '../engine/types'
import { phaseOf, START_FEN } from '../lib/chess'
import { classifyMove, lossBand } from './classify'
import { captureGain, lineMaterialLoss, offeredMaterial, plainRetreat, sacrificeValue } from './sacrifice'
import type { MoveClass } from './types'
import { ratingScale, winPercent } from './winChance'

describe('winPercent', () => {
  it('is 50 at equality and symmetric', () => {
    expect(winPercent({ cp: 0 })).toBeCloseTo(50)
    expect(winPercent({ cp: 300 }) + winPercent({ cp: -300 })).toBeCloseTo(100)
  })
  it('matches the lichess curve', () => {
    // +1.00 ≈ 59.1% in lichess's model
    expect(winPercent({ cp: 100 })).toBeCloseTo(59.1, 0)
  })
  it('maps mates to the extremes', () => {
    expect(winPercent({ mate: 3 })).toBe(100)
    expect(winPercent({ mate: -1 })).toBe(0)
  })
})

describe('accuracy', () => {
  it('gives 100 for a move that keeps the evaluation', () => {
    expect(moveAccuracy(60, 60)).toBe(100)
    expect(moveAccuracy(60, 65)).toBe(100)
  })
  it('drops sharply for big losses', () => {
    expect(moveAccuracy(80, 75)).toBeGreaterThan(80)
    expect(moveAccuracy(80, 30)).toBeLessThan(15)
  })
  type TestScore = number | { mate: number }
  const line = (score: TestScore, move = '') => ({ move, pv: [], ...(typeof score === 'number' ? { cp: score } : score) })
  const evalAt = (...lines: PositionEval['lines']): PositionEval => ({ depth: 16, source: 'engine', lines })
  /** A game in which e2e4 is always the move played; `cls` labels moves by index. */
  const movesOf = (positions: PositionEval[], cls: Record<number, MoveClass> = {}) =>
    positions.slice(1).map((_, i) => ({ color: i % 2 === 0 ? ('w' as const) : ('b' as const), cls: cls[i] ?? 'good', uci: 'e2e4' }))
  const accuracyFrom = (positions: PositionEval[], cls: Record<number, MoveClass> = {}) => gameAccuracy(positions, movesOf(positions, cls))
  /** The same when these are the scores (White's view) of the best other move in each position. */
  const accuracyOf = (scores: TestScore[], cls: Record<number, MoveClass> = {}) => accuracyFrom(scores.map((s) => evalAt(line(s))), cls)
  it('averages a score for every move', () => {
    expect(accuracyOf(Array(41).fill(0))).toEqual({ white: 100, black: 100 })
    // White gives away 0.027 of worth (level to -75) in one of two moves.
    const acc = accuracyOf([0, 0, 0, -75, -75])
    expect(acc.white).toBeCloseTo((100 + (74 - (0.007 / 0.03) * 39)) / 2, 5)
    expect(acc.black).toBe(100)
  })
  it('scores blunders below zero, but never a whole game', () => {
    // Level to -900 loses 0.272: about -82, so one in four moves costs far more than 25 points.
    expect(accuracyOf([0, 0, 0, 0, 0, 0, 0, -900]).white).toBeCloseTo((300 - 70 - 0.72 * 16) / 4, 5)
    expect(accuracyOf([0, -900, 0, -900, 0]).white).toBe(0)
  })
  it('gives book moves full marks and leaves forced moves out', () => {
    const scores = [0, -75, -75, -75, -75]
    const bad = accuracyOf(scores).white!
    expect(bad).toBeLessThan(90)
    expect(accuracyOf(scores, { 0: 'book' }).white).toBe(100)
    expect(accuracyOf(scores, { 2: 'forced' }).white).toBeCloseTo(2 * bad - 100, 5)
    expect(accuracyOf(scores, { 0: 'forced', 2: 'forced' }).white).toBe(100)
  })
  it('handles forced mates', () => {
    // A slower mate is a small slip; letting the mate go and being mated is a blunder.
    expect(accuracyOf([{ mate: 2 }, { mate: 5 }]).white).toBe(74)
    expect(accuracyOf([{ mate: -2 }, { mate: -1 }]).white).toBe(74)
    expect(accuracyOf([{ mate: 2 }, { mate: -0.5 }]).white).toBe(0)
    // Two ways to mate at once: the one played is as good as the engine's.
    expect(accuracyOf([{ mate: 1 }, { mate: 0.5 }]).white).toBe(100)
    // Mate in 2 before the move is mate in 1 after it: right on schedule.
    expect(accuracyOf([{ mate: 2 }, { mate: 1 }]).white).toBe(100)
  })
  it('keeps the move played as the best one until another move beats what it turned out to be worth', () => {
    // The engine liked e2e4 at +60, then found it worth only 10. Nothing else was better than that.
    const kept = [evalAt(line(60, 'e2e4'), line(5, 'd2d4')), evalAt(line(10))]
    expect(accuracyFrom(kept).white).toBe(100)
    const beaten = [evalAt(line(60, 'e2e4'), line(50, 'd2d4')), evalAt(line(10))]
    expect(accuracyFrom(beaten).white).toBeLessThan(100)
    // It liked another move, but e2e4 came out better.
    expect(accuracyFrom([evalAt(line(20, 'd2d4')), evalAt(line(30))]).white).toBe(100)
  })
  it('judges a move on what the position after it turned out to be worth', () => {
    // After Black's move the engine saw nothing for White; White's reply shows there was a pawn in it.
    const missed = [evalAt(line(0)), evalAt(line(0)), evalAt(line(0, 'd2d4')), evalAt(line(100))]
    expect(accuracyFrom(missed)).toMatchObject({ white: 100 })
    expect(accuracyFrom(missed).black!).toBeLessThan(70)
    // It saw a pawn there, and the best reply shows there was none: nothing to charge Black for.
    const imagined = [evalAt(line(0)), evalAt(line(0)), evalAt(line(100, 'e2e4'), line(-50, 'd2d4')), evalAt(line(0))]
    expect(accuracyFrom(imagined)).toEqual({ white: 100, black: 100 })
  })
  it('has no accuracy for a side that never moved', () => {
    expect(accuracyOf([0, 0])).toEqual({ white: 100, black: null })
    expect(accuracyOf([0])).toEqual({ white: null, black: null })
  })
  it('starts a game rating from the listed rating and moves it by the accuracy', () => {
    expect(gameRating(73.5, 1500)).toEqual({ rating: 1500 })
    // The first points above or below par count most.
    expect(gameRating(83.5, 1500)).toEqual({ rating: 1950 })
    expect(gameRating(93.5, 1500)).toEqual({ rating: 2150 })
    expect(gameRating(55, 1500)).toEqual({ rating: 900 })
    // The same accuracy means a stronger game from a weaker player.
    expect(gameRating(80, 800)).toEqual({ rating: 1350 })
    expect(gameRating(80, 2400)).toEqual({ rating: 2400 })
    // Never outside the ratings chess.com hands out.
    expect(gameRating(5, 500)).toEqual({ rating: 100 })
    expect(gameRating(100, 3300)).toEqual({ rating: 3500 })
  })
  it('counts moves made in a lost game for less in a game rating', () => {
    // White throws the game away on the third move. With little left to lose, the two after it score full marks.
    const thrown = [0, 0, 0, 0, 0, -600, -600, -600, -600, -600].map((s) => evalAt(line(s)))
    const { accuracy, ratingAccuracy } = gameAccuracies(thrown, movesOf(thrown))
    const blunder = -70 - 0.52 * 16
    expect(accuracy.white).toBeCloseTo((400 + blunder) / 5, 5)
    expect(ratingAccuracy.white).toBeCloseTo(accuracy.white! + 0.37 * ((200 + blunder) / 3 - accuracy.white!), 5)
    // Black was never lost, so it's the same figure.
    expect(ratingAccuracy.black).toBe(accuracy.black)
  })
  it('works out what a side played like from the accuracy made for it', () => {
    const summary = { accuracy: { white: 60, black: null }, ratingAccuracy: { white: 73.5, black: null } }
    expect(playedLike(summary, 'white', 1500)).toEqual({ rating: 1500 })
    expect(playedLike(summary, 'black', 1500)).toBeNull()
    // Without a listed rating, or in an old review, the accuracy is all there is.
    expect(playedLike(summary, 'white')).toEqual(gameRating(60))
    expect(playedLike({ accuracy: summary.accuracy }, 'white', 1500)).toEqual(gameRating(60, 1500))
  })
  it('gives a range when the game lists no rating', () => {
    const r = gameRating(80)
    expect('low' in r && r.high - r.low).toBeGreaterThanOrEqual(800)
    expect('low' in r && r.low).toBeLessThan(1500)
    expect('low' in r && r.high).toBeGreaterThan(1700)
    expect(formatGameRating(r)).toMatch(/^\d+–\d+$/)
    expect(formatGameRating(gameRating(80, 1200))).toMatch(/^\d+$/)
    expect(gameRating(5)).toMatchObject({ low: 100 })
  })
})

describe('classification', () => {
  const base = {
    epBefore: 0.5,
    epAfter: 0.5,
    playedIsBest: false,
    legalMoves: 30,
    isBook: false,
    sacrifice: 0,
    isRecapture: false,
  }
  it('uses loss bands', () => {
    expect(lossBand(0.01)).toBe('excellent')
    expect(lossBand(0.025)).toBe('excellent')
    expect(lossBand(0.026)).toBe('good')
    expect(lossBand(0.04)).toBe('good')
    expect(lossBand(0.08)).toBe('inaccuracy')
    expect(lossBand(0.15)).toBe('mistake')
    expect(lossBand(0.25)).toBe('mistake')
    expect(lossBand(0.4)).toBe('blunder')
  })
  it('tells a blunder from a mistake on the plain curve, whatever the rating', () => {
    // A strong player's curve is steep: a loss that looks like a blunder on it...
    const steep = { ...base, epBefore: 0.6, epAfter: 0.25 }
    // ...is a mistake when it costs less than 0.30 on the plain curve...
    expect(classifyMove({ ...steep, plainLoss: 0.22 })).toBe('mistake')
    // ...and a blunder beyond that.
    expect(classifyMove({ ...steep, plainLoss: 0.35 })).toBe('blunder')
    // Below the mistake band, the plain loss doesn't matter.
    expect(classifyMove({ ...base, epBefore: 0.6, epAfter: 0.52, plainLoss: 0.4 })).toBe('inaccuracy')
  })
  it('labels book, forced and best', () => {
    expect(classifyMove({ ...base, isBook: true })).toBe('book')
    expect(classifyMove({ ...base, legalMoves: 1 })).toBe('forced')
    expect(classifyMove({ ...base, playedIsBest: true })).toBe('best')
  })
  it('labels an only move as great', () => {
    const only = { ...base, playedIsBest: true, epBefore: 0.55, epAfter: 0.55, epSecond: 0.25 }
    expect(classifyMove(only)).toBe('great')
    // It need not change who is winning: the other moves only have to be clearly worse.
    const winning = { ...only, epBefore: 0.95, epAfter: 0.95, prevOpponentLoss: 0.05 }
    expect(classifyMove({ ...winning, epSecond: 0.79 })).toBe('great')
    // ...but not when the next-best move wins as well,
    expect(classifyMove({ ...winning, epSecond: 0.8 })).toBe('best')
    // ...or nearly does, when the opponent's last move left nothing to punish,
    expect(classifyMove({ ...winning, epSecond: 0.7, prevOpponentLoss: 0.04 })).toBe('best')
    expect(classifyMove({ ...winning, epSecond: 0.7, prevOpponentLoss: undefined })).toBe('best')
    expect(classifyMove({ ...winning, epSecond: 0.69, prevOpponentLoss: 0.04 })).toBe('great')
    // ...nor a routine recapture,
    expect(classifyMove({ ...only, isRecapture: true })).toBe('best')
    // ...nor the best try in a position that stays lost.
    expect(classifyMove({ ...only, epBefore: 0.3, epAfter: 0.3, epSecond: 0.1 })).toBe('best')
    // ...nor checkmate, however bad the other moves are.
    expect(classifyMove({ ...only, epBefore: 1, epAfter: 1, mateBefore: 1, mateAfter: 1, givesMate: true })).toBe('best')
    // ...nor a move the position dictated.
    expect(classifyMove({ ...only, dictated: true })).toBe('best')
  })
  it('does not call a capture that just wins material great', () => {
    const takes = { ...base, playedIsBest: true, epBefore: 0.75, epAfter: 0.75, epSecond: 0.4, materialWon: 3 }
    expect(classifyMove({ ...takes, rating: 1500 })).toBe('best')
    expect(classifyMove(takes)).toBe('best')
    // An even trade can still be the only good move...
    expect(classifyMove({ ...takes, rating: 1500, materialWon: 0 })).toBe('great')
    // ...and chess.com is kinder to beginners.
    expect(classifyMove({ ...takes, rating: 700 })).toBe('great')
  })
  it('does not call moving an attacked piece to safety great', () => {
    const saves = { ...base, playedIsBest: true, epSecond: 0.2, plainRetreat: true }
    expect(classifyMove({ ...saves, rating: 1358 })).toBe('best')
    expect(classifyMove({ ...saves, rating: 1358, plainRetreat: false })).toBe('great')
    // It is still great as the answer to a slip, for a strong player, or without a rating.
    expect(classifyMove({ ...saves, rating: 1358, prevOpponentLoss: 0.05 })).toBe('great')
    expect(classifyMove({ ...saves, rating: 2000 })).toBe('great')
    expect(classifyMove(saves)).toBe('great')
  })
  it('tells a plain retreat from one that makes a threat', () => {
    const retreat = (fen: string, san: string) => {
      const move = new Chess(fen).move(san)
      return plainRetreat(move.before, move.after, move.from, move.to)
    }
    // chess.com game of 2026-12-24: 10.Bd5 (great there) saves the bishop and hits the rook,
    // 10...Ra7 (not great) only saves the rook.
    expect(retreat('rnbq1rk1/4pp1p/p2p1bp1/1pp5/2B1P3/P2PBN2/1PP2PPP/R2QK2R w KQ - 0 10', 'Bd5')).toBe(false)
    expect(retreat('rnbq1rk1/4pp1p/p2p1bp1/1ppB4/4P3/P2PBN2/1PP2PPP/R2QK2R b KQ - 1 10', 'Ra7')).toBe(true)
    // From a knight a pawn attacks: Nc2 hits that pawn, Nb5 the one on a7.
    expect(retreat('4k3/p7/8/8/1p6/N7/8/4K3 w - - 0 1', 'Nb1')).toBe(true)
    expect(retreat('4k3/p7/8/8/1p6/N7/8/4K3 w - - 0 1', 'Nc2')).toBe(false)
    expect(retreat('4k3/p7/8/8/1p6/N7/8/4K3 w - - 0 1', 'Nb5')).toBe(false)
    // A piece nobody attacks, a capture and a check aren't retreats either.
    expect(retreat('4k3/8/8/8/8/8/8/R3K3 w - - 0 1', 'Ra2')).toBe(false)
    expect(retreat('4k3/2p5/1p6/1p6/1p6/N7/8/4K3 w - - 0 1', 'Nxb5')).toBe(false)
    expect(retreat('8/3k4/8/8/1p6/N7/8/4K3 w - - 0 1', 'Nc4')).toBe(true)
    expect(retreat('8/8/3k4/8/1p6/N7/8/4K3 w - - 0 1', 'Nc4+')).toBe(false)
  })
  it('calls keeping a level ending level best', () => {
    const shuffle = { ...base, epAfter: 0.496, moveNumber: 44, beforeCp: 2 }
    expect(classifyMove(shuffle)).toBe('best')
    expect(classifyMove({ ...shuffle, epAfter: 0.49 })).toBe('excellent')
    expect(classifyMove({ ...shuffle, moveNumber: 30 })).toBe('excellent')
    expect(classifyMove({ ...shuffle, beforeCp: -11 })).toBe('excellent')
  })
  it('labels a sound sacrifice as brilliant', () => {
    const sacrifice = { ...base, playedIsBest: true, epBefore: 0.6, epAfter: 0.62, sacrifice: 3 }
    expect(classifyMove(sacrifice)).toBe('brilliant')
    // A sacrifice that leaves you worse is not brilliant.
    expect(classifyMove({ ...base, epBefore: 0.6, epAfter: 0.2, sacrifice: 3 })).toBe('blunder')
    // Nor one made when a quiet move was winning by eight pawns anyway...
    expect(classifyMove({ ...sacrifice, alternativeCp: 750 })).toBe('brilliant')
    expect(classifyMove({ ...sacrifice, alternativeCp: 850 })).toBe('best')
    // ...unless it forces mate.
    expect(classifyMove({ ...sacrifice, alternativeCp: 850, mateAfter: 3 })).toBe('brilliant')
  })
  it('labels a failure to punish as a miss', () => {
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.6, prevOpponentLoss: 0.3 })).toBe('miss')
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.6 })).toBe('mistake')
    // Handing the gift straight back is still a miss, wherever it leaves the game.
    expect(classifyMove({ ...base, epBefore: 0.5, epAfter: 0.25, prevOpponentLoss: 0.3 })).toBe('miss')
    // Someone still losing after their best move had no chance to miss.
    const lost = { ...base, epBefore: 0.34, epAfter: 0.2, prevOpponentLoss: 0.2 }
    expect(classifyMove(lost)).toBe('mistake')
    expect(classifyMove({ ...lost, epBefore: 0.35 })).toBe('miss')
    // Giving back far more than the opponent handed over is a blunder of its own.
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.3, prevOpponentLoss: 0.12 })).toBe('blunder')
  })
  it('labels a mate let go by how short it was and what is left', () => {
    const won = { ...base, epBefore: 1, epAfter: 0.96, afterCp: 900 }
    expect(classifyMove({ ...won, mateBefore: 1 })).toBe('miss')
    expect(classifyMove({ ...won, mateBefore: 2 })).toBe('miss')
    // Mate in 3: held against a strong player only.
    expect(classifyMove({ ...won, mateBefore: 3 })).toBe('good')
    expect(classifyMove({ ...won, mateBefore: 3, rating: 2500 })).toBe('miss')
    // A longer one is only a miss when the win goes with it.
    expect(classifyMove({ ...won, mateBefore: 6 })).toBe('good')
    expect(classifyMove({ ...won, mateBefore: 6, epAfter: 0.6, afterCp: 110 })).toBe('miss')
    expect(classifyMove({ ...won, mateBefore: 2, epAfter: 0.1, afterCp: -500 })).toBe('miss')
  })
  it('is kinder about small slips in a game that is as good as lost', () => {
    const slip = { ...base, epBefore: 0.13, epAfter: 0.09 }
    expect(classifyMove(slip)).toBe('excellent')
    expect(classifyMove({ ...slip, rating: 1000 })).toBe('excellent')
    expect(classifyMove({ ...slip, rating: 900 })).toBe('good')
    // With a little more left, the same slip is only good...
    expect(classifyMove({ ...slip, epBefore: 0.15, epAfter: 0.11 })).toBe('good')
    // ...and a slightly bigger one is an inaccuracy, unless a strong player made it.
    const bigger = { ...base, epBefore: 0.25, epAfter: 0.19 }
    expect(classifyMove(bigger)).toBe('inaccuracy')
    expect(classifyMove({ ...bigger, rating: 1600 })).toBe('inaccuracy')
    expect(classifyMove({ ...bigger, rating: 2300 })).toBe('good')
    // Not when there was more to lose, or it lost more.
    expect(classifyMove({ ...bigger, rating: 2300, epBefore: 0.27, epAfter: 0.21 })).toBe('inaccuracy')
    expect(classifyMove({ ...bigger, rating: 2300, epBefore: 0.27 })).toBe('inaccuracy')
    // Allowing a quick mate is still a mistake.
    expect(classifyMove({ ...base, epBefore: 0.04, epAfter: 0, mateAfter: -2 })).toBe('mistake')
  })
  it('calls letting the opponent mate quickly a mistake, however lost the position was', () => {
    const lost = { ...base, epBefore: 0.03, epAfter: 0 }
    expect(classifyMove({ ...lost, mateAfter: -3 })).toBe('mistake')
    expect(classifyMove({ ...lost, epBefore: 0, mateAfter: -1 })).toBe('mistake')
    // A longer mate is good at best,
    expect(classifyMove({ ...lost, mateAfter: -4 })).toBe('good')
    expect(classifyMove({ ...lost, epBefore: 0, mateAfter: -9 })).toBe('good')
    expect(classifyMove({ ...lost, epBefore: 0.08, mateAfter: -4 })).toBe('inaccuracy')
    // one that was coming anyway doesn't count,
    expect(classifyMove({ ...lost, mateBefore: -3, mateAfter: -2 })).toBe('excellent')
    // the engine's own choice is still best,
    expect(classifyMove({ ...lost, playedIsBest: true, mateAfter: -3 })).toBe('best')
    // and throwing away a good position stays a blunder.
    expect(classifyMove({ ...base, epBefore: 0.5, epAfter: 0, mateAfter: -2 })).toBe('blunder')
  })
  it("calls a move that ties with the engine's choice best only for a strong player's second choice", () => {
    const tie = { ...base, rating: 2400, playedIsSecond: true }
    expect(classifyMove(tie)).toBe('best')
    expect(classifyMove({ ...tie, playedIsSecond: false })).toBe('excellent')
    expect(classifyMove({ ...tie, rating: 1500 })).toBe('excellent')
    expect(classifyMove({ ...tie, rating: undefined })).toBe('excellent')
    // In a level ending they are all best, as before.
    expect(classifyMove({ ...tie, rating: 1500, playedIsSecond: false, moveNumber: 40, beforeCp: 0 })).toBe('best')
  })
  it("is kinder to a strong player's slip in a game that is still as good as won", () => {
    const won = { ...base, epBefore: 0.98, epAfter: 0.91 }
    expect(classifyMove({ ...won, rating: 2400 })).toBe('excellent')
    expect(classifyMove({ ...won, epBefore: 0.95, rating: 2400 })).toBe('excellent')
    // Only for strong players, and only with that much left.
    expect(classifyMove({ ...won, rating: 1500 })).toBe('inaccuracy')
    expect(classifyMove(won)).toBe('inaccuracy')
    expect(classifyMove({ ...won, epBefore: 0.96, epAfter: 0.89, rating: 2400 })).toBe('inaccuracy')
  })
  it('needs a bigger loss for a mistake while still clearly ahead', () => {
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.74 })).toBe('inaccuracy')
    expect(classifyMove({ ...base, epBefore: 0.87, epAfter: 0.74 })).toBe('mistake')
    expect(classifyMove({ ...base, epBefore: 0.75, epAfter: 0.64 })).toBe('mistake')
  })
  it('calls a mistake that leaves a piece hanging a blunder', () => {
    // Big on a strong player's own curve, not quite a blunder on the plain one.
    const slip = { ...base, epBefore: 0.6, epAfter: 0.28, plainLoss: 0.2 }
    expect(classifyMove({ ...slip, sacrifice: 3 })).toBe('blunder')
    expect(classifyMove({ ...slip, sacrifice: 1 })).toBe('mistake')
    expect(classifyMove({ ...slip, epAfter: 0.32, sacrifice: 3 })).toBe('mistake')
  })
  it('needs lost material for a blunder once the engine lines are known', () => {
    // Dropping from 0.7 to 0.3: a blunder by its size alone...
    const slip = { ...base, epBefore: 0.7, epAfter: 0.3, plainLoss: 0.4 }
    expect(classifyMove(slip)).toBe('blunder')
    // ...but a mistake when the line it allows wins nothing the best line kept...
    expect(classifyMove({ ...slip, lineLoss: 0 })).toBe('mistake')
    // ...and a blunder when it drops as little as a pawn.
    expect(classifyMove({ ...slip, lineLoss: 1 })).toBe('blunder')
    // A smaller loss is a blunder too if material goes, down to 0.25 on the mover's curve.
    const smaller = { ...base, epBefore: 0.6, epAfter: 0.33, plainLoss: 0.15, lineLoss: 3 }
    expect(classifyMove(smaller)).toBe('blunder')
    expect(classifyMove({ ...smaller, epAfter: 0.36 })).toBe('mistake')
    // Throwing nearly everything away is one whatever is left on the board.
    expect(classifyMove({ ...base, epBefore: 0.85, epAfter: 0.2, lineLoss: 0 })).toBe('blunder')
    // So is walking into a forced mate from a position that wasn't lost.
    expect(classifyMove({ ...base, epBefore: 0.4, epAfter: 0, mateAfter: -5, lineLoss: 0 })).toBe('blunder')
    expect(classifyMove({ ...base, epBefore: 0.2, epAfter: 0, mateAfter: -2, lineLoss: 0 })).toBe('mistake')
    // A beginner's big loss stays a blunder by its size, and gains the material rule.
    expect(classifyMove({ ...slip, lineLoss: 0, rating: 800 })).toBe('blunder')
    expect(classifyMove({ ...smaller, rating: 800 })).toBe('blunder')
    expect(classifyMove({ ...slip, lineLoss: 0, rating: 1000 })).toBe('mistake')
    // Only a mistake or a blunder is touched: a miss stays a miss.
    expect(classifyMove({ ...slip, lineLoss: 3, prevOpponentLoss: 0.4 })).toBe('miss')
  })
  it('labels a slower mate by the moves it costs', () => {
    const mating = { ...base, epBefore: 1, epAfter: 1 }
    // The best move leaves one move fewer, so mate in 2 → mate in 1 loses nothing.
    expect(classifyMove({ ...mating, mateBefore: 2, mateAfter: 1 })).toBe('best')
    expect(classifyMove({ ...mating, mateBefore: 2, mateAfter: 2 })).toBe('excellent')
    // Taking a knight with mate in 2 on the board, and still mating in 3.
    expect(classifyMove({ ...mating, mateBefore: 2, mateAfter: 3 })).toBe('good')
    expect(classifyMove({ ...mating, mateBefore: 2, mateAfter: 4 })).toBe('miss')
    expect(classifyMove({ ...mating, mateBefore: 1, mateAfter: 1 })).toBe('excellent')
    expect(classifyMove({ ...mating, mateBefore: 1, mateAfter: 2 })).toBe('miss')
    expect(classifyMove({ ...mating, mateBefore: 1, mateAfter: 1, givesMate: true })).toBe('best')
    expect(classifyMove({ ...mating, mateBefore: 8, mateAfter: 14 })).toBe('excellent')
  })
  it('judges a strong player on a steeper curve', () => {
    expect(ratingScale()).toBe(1)
    expect(ratingScale(1000)).toBe(1)
    expect(ratingScale(400)).toBeCloseTo(0.7)
    expect(ratingScale(3000)).toBeCloseTo(2)
    expect(ratingScale(100)).toBe(0.6)
    expect(ratingScale(3600)).toBe(2.2)
    // Dropping from +1 to level: a mistake for a 2800, an inaccuracy for a 600.
    const loss = (rating: number) => (winPercent({ cp: 100 }, ratingScale(rating)) - 50) / 100
    expect(lossBand(loss(2800))).toBe('mistake')
    expect(lossBand(loss(600))).toBe('inaccuracy')
    expect(winPercent({ mate: 3 }, 2)).toBe(100)
    expect(winPercent({ cp: 150 })).toBeCloseTo(winPercent({ cp: 150 }, 1))
  })
})

describe('sacrifice detection', () => {
  it('sees a queen left en prise', () => {
    // Opera game, 16.Qb8+: the queen can be taken by the knight on d7.
    const chess = new Chess()
    chess.loadPgn(OPERA)
    const qb8 = chess.history({ verbose: true })[30]
    expect(qb8.san).toBe('Qb8+')
    expect(sacrificeValue(qb8.before, qb8.after)).toBeGreaterThanOrEqual(2)
  })
  it('does not count a defended trade', () => {
    // 1.e4 d5 2.exd5: pawn takes pawn, recapturable by queen, not a sacrifice
    const before = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    const after = 'rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2'
    expect(sacrificeValue(before, after)).toBeLessThan(2)
  })
  it('does not count a promotion the opponent can only trade off', () => {
    // 32.h8=Q Rxh8 33.Rxh8+: the new queen is "lost" for a rook, but it was a pawn a move ago.
    const before = '1kr5/1p4QP/p7/3p4/6P1/Pq6/1P6/K1b4R w - - 0 32'
    const chess = new Chess(before)
    chess.move('h8=Q')
    expect(sacrificeValue(before, chess.fen())).toBeLessThan(2)
  })
  it('counts a capture-promotion as material won', () => {
    const before = '6rk/5P2/8/8/8/8/8/K7 w - - 0 1'
    const chess = new Chess(before)
    chess.move('fxg8=Q+')
    expect(sacrificeValue(before, chess.fen())).toBeLessThan(0)
  })
  it('counts a piece left en prise when another move would have saved it', () => {
    // 12...Qf5 leaves the d8 rook to Bxd8 (the exchange); 12...f6 blocked the bishop.
    const chess = new Chess()
    chess.loadPgn(QF5_GAME)
    const qf5 = chess.history({ verbose: true }).find((m) => m.san === 'Qf5')!
    expect(sacrificeValue(qf5.before, qf5.after)).toBe(2)
  })
  it('does not count material no move could have saved', () => {
    // Nc2+ forks king and rook: whichever way the king goes, the rook is lost.
    const before = '4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1'
    const chess = new Chess(before)
    chess.move('Kf2')
    expect(sacrificeValue(before, chess.fen())).toBe(0)
  })
  it('scores a promotion taken for free as giving up only the pawn', () => {
    const before = '3r3k/2P5/8/8/8/8/8/7K w - - 0 1'
    const chess = new Chess(before)
    chess.move('c8=Q')
    expect(sacrificeValue(before, chess.fen())).toBe(1)
  })
})


describe('material lost along the line', () => {
  // White's knight on e5 is attacked by the d6 pawn.
  const fen = '4k3/8/3p4/4N3/8/8/7P/6K1 w - - 0 1'
  it('counts what the played line drops and the best line keeps', () => {
    expect(lineMaterialLoss(fen, ['h2h3', 'd6e5'], ['e5f3', 'e8e7'], 6)).toBe(3)
    // Moving the knight away loses nothing.
    expect(lineMaterialLoss(fen, ['e5c4', 'e8e7'], ['e5f3', 'e8e7'], 6)).toBe(0)
  })
  it('settles a capture left hanging where the line stops', () => {
    // The line ends before ...dxe5 is played: the knight still counts as lost.
    expect(lineMaterialLoss(fen, ['h2h3'], ['e5f3'], 6)).toBe(3)
    expect(lineMaterialLoss(fen, ['h2h3', 'd6e5', 'h3h4'], ['e5f3'], 1)).toBe(3)
  })
  it('is nothing when the best line loses as much', () => {
    // No best line saves the knight here: it is pinned to the king and attacked by a pawn.
    const pinned = '4r1k1/8/3p4/4N3/8/8/8/4K3 w - - 0 1'
    expect(lineMaterialLoss(pinned, ['e1d2', 'd6e5'], ['e1f1', 'd6e5'], 6)).toBe(0)
  })
  it('is nothing for an even trade, and the difference for a bad one', () => {
    // The knight is guarded by a pawn: a bishop for it is even, a rook loses two.
    expect(lineMaterialLoss('4k3/8/4p3/3n4/8/5B2/8/4K3 w - - 0 1', ['f3d5', 'e6d5'], ['e1e2'], 6)).toBe(0)
    expect(lineMaterialLoss('4k3/8/4p3/3n4/8/8/3R4/4K3 w - - 0 1', ['d2d5', 'e6d5'], ['e1e2'], 6)).toBe(2)
  })
  it('stops at a move that does not fit the position', () => {
    expect(lineMaterialLoss(fen, ['h2h3', 'a1a8'], ['e5f3'], 6)).toBe(3)
  })
})

describe('captureGain', () => {
  const gain = (fen: string, san: string) => {
    const m = new Chess(fen).move(san)
    return captureGain(m.after, m.to, m.captured!)
  }
  it('counts a free piece in full', () => {
    expect(gain('4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 1', 'Rxd5')).toBe(3)
  })
  it('takes off what the opponent wins back', () => {
    // The knight is guarded by a pawn: a bishop for it is even, a rook loses two.
    expect(gain('4k3/8/4p3/3n4/8/5B2/8/4K3 w - - 0 1', 'Bxd5')).toBe(0)
    expect(gain('4k3/8/4p3/3n4/8/8/3R4/4K3 w - - 0 1', 'Rxd5')).toBe(-2)
    // A pawn takes a guarded queen: eight up even after the recapture.
    expect(gain('4k3/8/4p3/3q4/4P3/8/8/4K3 w - - 0 1', 'exd5')).toBe(8)
  })
})

/** offeredMaterial for one move, given in SAN. */
function offered(fen: string, san: string) {
  const m = new Chess(fen).move(san)
  return offeredMaterial(fen, m.after, m.to)
}

// Positions from chess.com games, labelled by chess.com Game Review (Chessigma's benchmark).
describe('material offered, as Brilliant counts it', () => {
  it('counts a queen given for a rook', () => {
    // 11.Qxb8+!! (chess.com: brilliant) Nxb8: the queen took a rook, and goes for nothing more.
    expect(offered('1r4k1/pQ1n1ppp/2pbpn2/q2p1b2/2PP4/2N1P1B1/PP3PPP/R3KBNR w KQ - 3 11', 'Qxb8+')).toBe(9)
  })
  it('counts the exchange given when the rook can be taken', () => {
    // 37...Rxf6!! (chess.com: brilliant) 38.gxf6: rook for bishop.
    expect(offered('4r1k1/5p2/1p2pBp1/p2p2P1/2n5/P4r2/4K3/R6R b - - 9 37', 'Rxf6')).toBe(5)
  })
  it('counts a piece left to be taken while the mover plays elsewhere', () => {
    // 23.hxg6!! (chess.com: brilliant) leaves the e3 bishop to the f4 pawn.
    expect(offered('2r3k1/pb1r2bp/1p1q2p1/n2Pp1NP/2P2p2/1P1BB2Q/P4P2/2R1K1R1 w - - 0 23', 'hxg6')).toBe(2)
  })
  it('sees a queen left en prise', () => {
    // Opera game, 16.Qb8+: the queen can be taken by the knight on d7.
    const chess = new Chess()
    chess.loadPgn(OPERA)
    const qb8 = chess.history({ verbose: true })[30]
    expect(offeredMaterial(qb8.before, qb8.after, qb8.to)).toBe(9)
  })
  it('does not count a capture that wins more than it risks', () => {
    // Qxd7 Rxd7 Rxd7: the queen goes, but for two rooks.
    expect(offered('3r2k1/3r1ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 1', 'Qxd7')).toBe(0)
  })
  it('does not count a plain trade or a pawn', () => {
    // 1.e4 d5 2.exd5 Qxd5
    expect(offered('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'exd5')).toBe(0)
  })
  it('does not count a promotion the opponent can only trade off', () => {
    expect(offered('1kr5/1p4QP/p7/3p4/6P1/Pq6/1P6/K1b4R w - - 0 32', 'h8=Q')).toBe(0)
  })
  it('does not count a piece left behind when getting out of check', () => {
    expect(offered('4k3/8/8/3p4/4N3/8/8/r3K3 w - - 0 1', 'Ke2')).toBe(0)
  })
  it('does not count a piece that can be won straight back', () => {
    // 12...Qf5 leaves the d8 rook to Bxd8, and ...Rxd8 takes the bishop back. chess.com
    // did call this one brilliant, but in the benchmark only about one such offer in
    // five is, so the rule lets it go.
    const chess = new Chess()
    chess.loadPgn(QF5_GAME)
    const qf5 = chess.history({ verbose: true }).find((m) => m.san === 'Qf5')!
    expect(offeredMaterial(qf5.before, qf5.after, qf5.to)).toBe(0)
  })
  it('does not count a piece left hanging while a pawn queens', () => {
    // The rook on c7 can go: 38...Kxc7 39.a8=Q. chess.com doesn't call 38.a7 brilliant.
    expect(offered('3k4/2R3pp/P3p3/8/3b4/6P1/7P/5K2 w - - 1 38', 'a7')).toBe(0)
    // The same rook left hanging with no pawn about to queen is still an offer.
    expect(offered('3k4/2R3pp/P3p3/8/3b4/6P1/7P/5K2 w - - 1 38', 'Ke2')).toBe(5)
  })
})

describe('phases', () => {
  const endgameFen = '8/5k2/8/3R4/8/2B5/5K2/8 w - - 0 50'
  it('splits a game into opening, middlegame and endgame', () => {
    expect(phaseOf(10, START_FEN)).toBe('opening')
    expect(phaseOf(40, START_FEN)).toBe('middlegame')
    expect(phaseOf(80, endgameFen)).toBe('endgame')
  })
  it("scores each phase as the game's accuracy does", () => {
    // White gives away 75 centipawns in the opening and 900 in the endgame; Black nothing.
    const scores = [0, -75, -75, -75, -75, -975]
    const positions = scores.map((cp): PositionEval => ({ depth: 16, source: 'engine', lines: [{ move: 'a1a2', pv: ['a1a2'], cp }] }))
    const moves = [1, 2, 3, 80, 81].map((ply, i) => ({
      ply,
      color: i % 2 ? ('b' as const) : ('w' as const),
      fenBefore: ply > 24 ? endgameFen : START_FEN,
      cls: 'good' as MoveClass,
      uci: 'e2e4',
    }))
    const white = phaseAccuracy(positions, moves, 'w')
    expect(white.opening).toBeGreaterThan(75)
    expect(white.opening).toBeLessThan(85)
    expect(white.middlegame).toBeNull()
    // The blunder scores below zero, and a phase never does.
    expect(white.endgame).toBe(0)
    const scored = moveScores(positions, moves)
    expect(scored[4]).toBeLessThan(-60)
    expect(gameAccuracy(positions, moves).white).toBeCloseTo((2 * white.opening! + scored[4]!) / 3, 5)
    expect(phaseAccuracy(positions, moves, 'b')).toEqual({ opening: 100, middlegame: null, endgame: 100 })
    // Forced moves don't count, and a review saved without its evaluations has nothing to go on.
    expect(phaseAccuracy(positions, moves.map((m) => ({ ...m, cls: m.ply === 81 ? 'forced' : m.cls })), 'w').endgame).toBeNull()
    expect(phaseAccuracy([], moves, 'w')).toEqual({ opening: null, middlegame: null, endgame: null })
  })
  it('grades phases with move classes', () => {
    expect([97, 90, 80, 70, 30].map(phaseGrade)).toEqual(['best', 'excellent', 'good', 'inaccuracy', 'mistake'])
  })
})

describe('the second look', () => {
  it("goes to a close second choice of the engine's, whatever its label", async () => {
    const { buildReview, movesToRecheck, parseGame } = await import('./reviewGame')
    const game = parseGame('[SetUp "1"]\n[FEN "4k3/pppp1ppp/8/8/8/8/PPPP1PPP/4K3 w - - 0 1"]\n\n1. a3')
    const before: PositionEval = {
      depth: 16,
      source: 'engine',
      lines: [
        { move: 'd2d4', pv: ['d2d4'], cp: 50 },
        { move: 'a2a3', pv: ['a2a3'], cp: 30 },
      ],
    }
    const after = (cp: number): PositionEval => ({ depth: 16, source: 'engine', lines: [{ move: 'd7d5', pv: ['d7d5'], cp }] })
    // 1.a3 loses 2.75%: Good, and close enough to the engine's choice to search again.
    const close = [before, after(20)]
    const moves = buildReview(game, close).moves
    expect(moves[0].cls).toBe('good')
    expect(movesToRecheck(close, moves)).toEqual([0])
    // Losing 3.2% it is too far behind,
    const far = [before, after(15)]
    expect(movesToRecheck(far, buildReview(game, far).moves)).toEqual([])
    // and so is a move the engine didn't rank second.
    const third = [{ ...before, lines: [before.lines[0], { move: 'e2e4', pv: ['e2e4'], cp: 30 }] }, after(20)]
    expect(movesToRecheck(third, buildReview(game, third).moves)).toEqual([])
  })
})

describe('buildReview with reuse', () => {
  it('re-labels only the moves next to a changed position, as a full rebuild would', { timeout: 60_000, tags: ['slow'] }, async () => {
    const { loadBook } = await import('../openings/book')
    const { buildReview, parseGame } = await import('./reviewGame')
    await loadBook()
    // A middlegame (out of book), 14 plies of the first legal move each turn.
    const chess = new Chess('r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8')
    for (let i = 0; i < 14; i++) chess.move(chess.moves()[i % 3])
    // Strong White, weak Black: labels are judged on each player's rating curve.
    const game = parseGame(`[WhiteElo "2700"]\n[BlackElo "600"]\n${chess.pgn()}`)
    let seed = 1
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const randomEval = (i: number) => {
      const fen = game.fens[i]
      const legal = new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))
      const played = i < game.moves.length ? game.moves[i].from + game.moves[i].to : legal[0]
      const first = rnd() < 0.5 ? played : legal[Math.floor(rnd() * legal.length)]
      const second = legal.find((u) => u !== first) ?? first
      const cp = Math.round((rnd() - 0.5) * 1200)
      return {
        depth: 16,
        source: 'engine' as const,
        lines: [
          { move: first, pv: [first], cp },
          { move: second, pv: [second], cp: cp - Math.round(rnd() * 300) },
        ],
      }
    }
    /** Changes position k: redoing the moves around it has to give what a full rebuild does. */
    const change = (evals: PositionEval[], base: ReturnType<typeof buildReview>, k: number, to: PositionEval, what: string) => {
      const next = [...evals]
      next[k] = to
      const full = buildReview(game, next)
      expect(buildReview(game, next, { moves: base.moves, redo: new Set([k - 1, k, k + 1]) }), `${what}, position ${k}`).toEqual(full)
      return full
    }

    // A miss answers the opponent's mistake, so the label of the move after can change too. Random
    // scores hardly ever do that (1 change in 50): set it up at every position instead.
    const scored = (i: number, cp: number): PositionEval => {
      const played = i < game.moves.length ? game.moves[i].from + game.moves[i].to : ''
      const [a, b] = new Chess(game.fens[i]).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? '')).filter((u) => u !== played)
      return { depth: 16, source: 'engine', lines: [a, b].map((move) => ({ move, pv: [move], cp })) }
    }
    for (let k = 1; k + 1 < game.moves.length; k++) {
      const winning = game.moves[k + 1].color === 'w' ? 600 : -600
      // Move k throws a level game away, and move k + 1 throws it back: a miss.
      const evals = game.fens.map((_, i) => scored(i, i === k + 1 ? winning : 0))
      const base = buildReview(game, evals)
      expect(base.moves[k + 1].cls, `position ${k}`).toBe('miss')
      // With position k lost already, move k gave nothing away.
      const full = change(evals, base, k, scored(k, winning), 'a miss')
      expect(full.moves[k + 1].cls, `position ${k}`).not.toBe('miss')
    }

    // And whatever else random scores turn up.
    for (let trial = 0; trial < 3; trial++) {
      const evals = game.fens.map((_, i) => randomEval(i))
      const base = buildReview(game, evals)
      for (let k = 1; k < game.moves.length; k++) change(evals, base, k, randomEval(k), `trial ${trial}`)
    }
  })
})
