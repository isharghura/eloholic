import { describe, expect, it } from 'vitest'
import { gamePrompt } from './prompt'
import { parseGame } from '../analysis/reviewGame'
import type { MoveReview, ReviewSummary } from '../analysis/types'
import type { GameRecord } from '../db/db'

describe('gamePrompt', () => {
  const pgn = '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
  const parsed = parseGame(pgn)
  const game = {
    id: 'pgn:1', platform: 'pgn', owner: '', pgn, plies: 7, result: '1-0', timeClass: 'blitz', date: Date.UTC(2026, 11, 1),
    white: { name: 'alice', rating: 1500 }, black: { name: 'bob', rating: 1480 }, userColor: 'black', opening: 'Napoleon Attack',
  } as GameRecord
  const blunder: MoveReview = {
    ply: 6, san: 'Nf6', uci: 'g8f6', color: 'b', fenBefore: parsed.fens[5], fenAfter: parsed.fens[6], cls: 'blunder',
    epBefore: 0.5, epAfter: 0, accuracy: 0, bestUci: 'g7g6', bestSan: 'g6', bestPv: ['g7g6', 'h5f3'], coach: 'Nf6 allows mate in 1. Best was g6.',
  }
  const reviews = parsed.moves.map((m, i) => (i === 5 ? blunder : ({ ...blunder, ply: i + 1, san: m.san, uci: m.lan, color: m.color, cls: 'best', coach: '' }) as MoveReview))
  const positions = parsed.fens.map((_, i) => ({ depth: 18, source: 'engine' as const, lines: [{ move: '', pv: [], ...(i === 6 ? { mate: 1 } : { cp: 30 }) }] }))
  const summary: ReviewSummary = {
    accuracy: { white: 98.2, black: 41.5 },
    counts: { white: {}, black: { blunder: 1, inaccuracy: 2 } }, keyMoments: [6],
  }
  const base = { game, parsed, reviews, summary, positions, ply: 6, fen: parsed.fens[6], variation: null }

  it('has the game, the review, the key moment, the position and the PGN', () => {
    const t = gamePrompt(base)
    expect(t).toContain('alice (1500) (White) vs bob (1480) (Black)')
    expect(t).toContain('I played Black.')
    expect(t).toContain('Black: accuracy 41.5%, played this game like ~750; 1 blunder, 2 inaccuracies.')
    expect(t).toContain('- 3... Nf6?? (Blunder, Black). Best was g6 (line: g6 Qf3). Eval +0.3 → M1.')
    expect(t).toContain(`after 3... Nf6. FEN: ${parsed.fens[6]}`)
    expect(t).toContain('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#')
    // No date in the PGN: don't present the import time as the game's date. No "?" tags.
    expect(t).toContain('Result 1-0. Blitz. Opening: Napoleon Attack.')
    expect(t).not.toContain('"?"')
  })

  it('asks for a review when there is none, and describes side lines', () => {
    const t = gamePrompt({ ...base, reviews: undefined, summary: undefined, ply: 2, fen: 'x', variation: { basePly: 2, sans: ['Nf3', 'Nc6'], idx: 1 } })
    expect(t).toContain('has not been reviewed yet')
    expect(t).not.toContain('Key moments')
    expect(t).toContain("side line after 1... e5: Nf3. FEN: x")
  })
})
