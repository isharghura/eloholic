import { Chess } from 'chess.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudEval } from '../engine/remote'
import type { PositionEval } from '../engine/types'
import { standardCastling } from '../lib/chess'
import { isCorrect } from '../puzzles/generate'
import { fixPuzzleCastling, fixReviewCastling } from './fixCastling'
import type { MoveClass, MoveReview, ReviewSummary } from './types'

/** Italian game, White to move and able to castle. */
const ITALIAN = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'
const BOTH_SIDES = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1'

afterEach(() => vi.unstubAllGlobals())

describe('standardCastling', () => {
  it('rewrites castling on either side, for both colours', () => {
    expect(standardCastling(BOTH_SIDES, ['e1h1', 'e8a8'])).toEqual(['e1g1', 'e8c8'])
    expect(standardCastling(BOTH_SIDES, ['e1a1', 'e8h8'])).toEqual(['e1c1', 'e8g8'])
  })

  it('finds castling further down a line', () => {
    expect(standardCastling(ITALIAN, ['d2d3', 'f8c5', 'e1h1', 'e8h8'])).toEqual(['d2d3', 'f8c5', 'e1g1', 'e8g8'])
  })

  it('leaves a rook going from e1 to h1 alone', () => {
    const line = ['e1h1']
    expect(standardCastling('6k1/8/8/8/8/8/1K6/4R3 w - - 0 1', line)).toBe(line)
  })

  it('returns the same line when it is already standard', () => {
    const line = ['e1g1', 'f8c5']
    expect(standardCastling(ITALIAN, line)).toBe(line)
  })
})

it('reads castling from the lichess cloud as a move the board can play', async () => {
  const body = { depth: 40, pvs: [{ moves: 'e1h1 f8c5', cp: 20 }, { moves: 'd2d3 f8c5 e1h1', cp: 15 }] }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body)))
  const pe = await cloudEval(ITALIAN, 16, 2)
  expect(pe!.lines.map((l) => l.pv)).toEqual([['e1g1', 'f8c5'], ['d2d3', 'f8c5', 'e1g1']])
  expect(pe!.lines[0].move).toBe('e1g1')
})

describe('fixPuzzleCastling', () => {
  it('makes castling a correct answer', () => {
    const p = { fen: ITALIAN, solution: ['e1h1'], accept: ['d2d3'] }
    expect(isCorrect(p.fen, 'e1g1', p.solution[0], p.accept)).toBe(false)
    expect(fixPuzzleCastling(p)).toBe(true)
    expect(isCorrect(p.fen, 'e1g1', p.solution[0], p.accept)).toBe(true)
  })

  it('fixes castling among the other good moves', () => {
    const p = { fen: ITALIAN, solution: ['d2d3'], accept: ['e1h1', 'b1c3'] }
    expect(fixPuzzleCastling(p)).toBe(true)
    expect(p).toEqual({ fen: ITALIAN, solution: ['d2d3'], accept: ['e1g1', 'b1c3'] })
  })

  it('leaves other puzzles alone', () => {
    expect(fixPuzzleCastling({ fen: ITALIAN, solution: ['d2d3'] })).toBe(false)
  })
})

describe('fixReviewCastling', () => {
  const review = (san: string, cls: MoveClass, bestPv = ['e1h1', 'f8c5']) => {
    const chess = new Chess(ITALIAN)
    const m = chess.move(san)
    const move: MoveReview = {
      ply: 7, san: m.san, uci: m.from + m.to, color: 'w', fenBefore: ITALIAN, fenAfter: chess.fen(), cls,
      epBefore: 0.52, epAfter: 0.5, accuracy: 95, bestUci: bestPv[0], bestPv, coach: `${m.san} is ${cls}.`,
    }
    const positions: PositionEval[] = [
      { depth: 40, source: 'cloud', lines: [{ move: bestPv[0], pv: bestPv, cp: 20 }] },
      { depth: 40, source: 'cloud', lines: [{ move: 'f8c5', pv: ['f8c5'], cp: 5 }] },
    ]
    const summary: ReviewSummary = { accuracy: { white: 80, black: null }, counts: { white: { [cls]: 1 }, black: {} }, keyMoments: [] }
    return { moves: [move], positions, summary }
  }

  it('says what the best move was', () => {
    const a = review('a3', 'inaccuracy')
    expect(fixReviewCastling(a)).toBe(true)
    expect(a.moves[0]).toMatchObject({ cls: 'inaccuracy', bestUci: 'e1g1', bestSan: 'O-O', bestPv: ['e1g1', 'f8c5'] })
    expect(a.moves[0].coach).toContain('Best was O-O, which gets the king safe.')
    expect(a.positions[0].lines[0]).toMatchObject({ move: 'e1g1', pv: ['e1g1', 'f8c5'] })
  })

  it('sees that castling was the best move', () => {
    const a = review('O-O', 'excellent')
    expect(fixReviewCastling(a)).toBe(true)
    expect(a.moves[0]).toMatchObject({ cls: 'best', coach: 'O-O gets the king safe.' })
    expect(a.summary.counts.white).toEqual({ best: 1 })
    expect(a.summary.accuracy.white).toBe(100)
  })

  it('keeps the label and text when only a later move of the line is castling', () => {
    const a = review('a3', 'inaccuracy', ['d2d3', 'f8c5', 'e1h1'])
    expect(fixReviewCastling(a)).toBe(true)
    expect(a.moves[0]).toMatchObject({ cls: 'inaccuracy', coach: 'a3 is inaccuracy.', bestPv: ['d2d3', 'f8c5', 'e1g1'] })
  })

  it('changes nothing in other reviews', () => {
    const a = review('a3', 'inaccuracy', ['d2d3', 'f8c5'])
    const copy = structuredClone(a)
    expect(fixReviewCastling(a)).toBe(false)
    expect(a).toEqual(copy)
  })
})
