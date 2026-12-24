import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { demoteStaleBrilliants, redoDepth, refreshAccuracy } from './fixStaleReview'
import type { MoveReview, ReviewSummary } from './types'

function move(fenBefore: string, san: string, extra: Partial<MoveReview> = {}): MoveReview {
  const chess = new Chess(fenBefore)
  const m = chess.move(san)
  return {
    ply: 63,
    san: m.san,
    uci: m.lan,
    color: m.color,
    fenBefore,
    fenAfter: chess.fen(),
    cls: 'brilliant',
    epBefore: 0.97,
    epAfter: 0.99,
    accuracy: 100,
    bestUci: m.lan,
    coach: `${m.san}!! A brilliant sacrifice.`,
    ...extra,
  }
}

const summary = (): ReviewSummary => ({
  accuracy: { white: 90, black: 80 },
  counts: { white: { brilliant: 1, best: 10 }, black: {} },
  keyMoments: [20, 63],
})

describe('demoteStaleBrilliants', () => {
  it('demotes a saved h8=Q "brilliant" to best', () => {
    const review = { moves: [move('1kr5/1p4QP/p7/3p4/6P1/Pq6/1P6/K1b4R w - - 0 32', 'h8=Q')], summary: summary() }
    expect(demoteStaleBrilliants(review)).toBe(true)
    expect(review.moves[0].cls).toBe('best')
    expect(review.moves[0].coach).toBe('h8=Q is the best move.')
    expect(review.summary.counts.white).toEqual({ best: 11 })
    expect(review.summary.keyMoments).toEqual([20])
  })

  it('demotes to excellent when the move was not the engine’s first choice', () => {
    const review = {
      moves: [move('1kr5/1p4QP/p7/3p4/6P1/Pq6/1P6/K1b4R w - - 0 32', 'h8=Q', { bestUci: 'g7h8' })],
      summary: summary(),
    }
    demoteStaleBrilliants(review)
    expect(review.moves[0].cls).toBe('excellent')
  })

  it('keeps a real sacrifice brilliant', () => {
    // Opera game, 16.Qb8+!!
    const review = {
      moves: [move('4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16', 'Qb8+')],
      summary: summary(),
    }
    expect(demoteStaleBrilliants(review)).toBe(false)
    expect(review.moves[0].cls).toBe('brilliant')
  })
})

describe('refreshAccuracy', () => {
  it('recomputes game accuracy and the rating estimate from the saved evals', () => {
    const chess = new Chess()
    const moves: MoveReview[] = []
    for (const san of ['e4', 'e5', 'Qh5', 'Nc6']) {
      moves.push(move(chess.fen(), san, { cls: 'good', ...(san === 'Qh5' && { bestUci: 'g1f3' }) }))
      chess.move(san)
    }
    // White's second move, Qh5, gives away a pawn's worth; nothing else changes.
    const cps = [20, 20, 20, -80, -80]
    const review = {
      positions: cps.map((cp) => ({ depth: 16, source: 'engine' as const, lines: [{ move: '', pv: [], cp }] })),
      moves,
      summary: { ...summary(), accuracy: { white: 1, black: 2 } },
    }
    refreshAccuracy(review)
    const { white, black } = review.summary.accuracy
    expect(black).toBe(100)
    expect(white!).toBeGreaterThan(50)
    expect(white!).toBeLessThan(100)
  })
})

describe('redoDepth', () => {
  const review = (depth: number, sources: PositionEval['source'][], engine = 'lite-single') => ({
    engine,
    depth,
    positions: sources.map((source): PositionEval => ({ source, depth, lines: [] })),
  })

  it('redoes a background review at full strength', () => {
    expect(redoDepth(review(12, ['cloud', 'engine']), 16)).toBe(16)
  })

  it('leaves a full-strength review alone', () => {
    expect(redoDepth(review(16, ['cloud', 'engine', 'terminal']), 16)).toBeNull()
    expect(redoDepth(review(20, ['engine']), 16)).toBeNull()
  })

  it('redoes a review holding tablebase scores, never shallower than it was', () => {
    expect(redoDepth(review(16, ['engine', 'tablebase']), 16)).toBe(16)
    expect(redoDepth(review(20, ['engine', 'tablebase']), 16)).toBe(20)
    expect(redoDepth(review(12, ['engine', 'tablebase']), 16)).toBe(16)
  })

  it('leaves a shared review as its sender saw it', () => {
    expect(redoDepth(review(12, ['engine', 'tablebase'], 'shared'), 16)).toBeNull()
  })
})
