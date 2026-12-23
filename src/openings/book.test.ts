import { Chess } from 'chess.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { classifyMove } from '../analysis/classify'
import { buildReview, parseGame } from '../analysis/reviewGame'
import { isBookPosition, isNamedLine, loadBook } from './book'

const after = (moves: string) => {
  const chess = new Chess()
  for (const san of moves.split(' ')) chess.move(san)
  return chess.fen()
}

const base = { epBefore: 0.6, epAfter: 0.6, playedIsBest: true, legalMoves: 30, sacrifice: 3, isRecapture: false, alternativeCp: 0 }

describe('opening book', () => {
  beforeAll(() => loadBook())

  it('knows theory beyond the named lines, by any move order', () => {
    expect(isBookPosition(new Chess().fen())).toBe(true)
    expect(isBookPosition(after('d4 Nf6 c4 e6 Nf3 d5'))).toBe(true)
    expect(isBookPosition(after('Nf3 d5 d4 e6 c4 Nf6'))).toBe(true)
    // Named, but too rare in master games to call theory.
    const rare = after('e4 e5 Ke2')
    expect(isNamedLine(rare)).toBe(true)
    expect(isBookPosition(rare)).toBe(false)
  })

  it('lets a sacrifice in theory be brilliant, but not on a named line', () => {
    expect(classifyMove({ ...base, isBook: true, unnamedBook: true })).toBe('brilliant')
    expect(classifyMove({ ...base, isBook: true })).toBe('book')
    expect(classifyMove({ ...base, isBook: true, unnamedBook: true, sacrifice: 0 })).toBe('book')
  })

  it('labels book moves again once a game is back in theory', () => {
    // 1.Nc3 Nf6 2.Nb1 loses two moves; 2...Ng8 is the starting position again.
    const game = parseGame('1. Nc3 Nf6 2. Nb1 Ng8 3. e4 e5 *')
    const evals = game.fens.map(() => ({ depth: 1, source: 'engine' as const, lines: [{ pv: [], cp: 20 }] }))
    const labels = buildReview(game, evals).moves.map((m) => m.cls === 'book')
    expect(labels[0]).toBe(true)
    expect(labels[2]).toBe(false)
    expect(labels.slice(4)).toEqual([true, true])
  })
})
