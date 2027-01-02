import { describe, expect, it } from 'vitest'
import { isStop, leftGame, mendLine, moveMs, nextStop, replyToBadMove, retryVerdict, whyBest, withoutAnswer } from './guided'
import type { MoveClass, MoveReview } from './types'

const moves = (classes: MoveClass[]): MoveReview[] =>
  classes.map((cls, i) => ({ ply: i + 1, cls, color: i % 2 === 0 ? 'w' : 'b' }) as MoveReview)

describe('guided review stops', () => {
  //                     1       2        3            4          5         6       7
  const game = moves(['book', 'blunder', 'best', 'inaccuracy', 'great', 'mistake', 'good'])

  it('stops only on your own notable moves', () => {
    expect(nextStop(game, 0, 'w')).toBe(5) // black's blunder (2) and inaccuracy (4) don't stop
    expect(nextStop(game, 5, 'w')).toBeNull()
    expect(nextStop(game, 0, 'b')).toBe(2)
    expect(nextStop(game, 2, 'b')).toBe(4)
    expect(nextStop(game, 4, 'b')).toBe(6)
  })

  it('stops on both sides when the user is unknown', () => {
    expect(nextStop(game, 0, null)).toBe(2)
    expect(nextStop(game, 2, null)).toBe(4)
    expect(nextStop(game, 4, null)).toBe(5)
  })

  it('says whether the move at a ply is a stop', () => {
    expect(isStop(game, 5, 'w')).toBe(true)
    expect(isStop(game, 3, 'w')).toBe(false)
    expect(isStop(game, 0, 'w')).toBe(false)
    expect(isStop(game, 99, 'w')).toBe(false)
  })
})

describe('how long a move stays on the board', () => {
  it('goes by the speed chosen', () => {
    expect(moveMs('slow', 200)).toBe(1000)
    expect(moveMs('normal', 200)).toBe(600)
    expect(moveMs('fast', 200)).toBe(300)
  })

  it('is never rushed for a move you haven’t seen', () => {
    expect(moveMs('fast', 200, true)).toBe(600)
    expect(moveMs('slow', 200, true)).toBe(1000)
  })

  it('leaves a slow slide time to finish', () => {
    expect(moveMs('fast', 320)).toBe(420)
  })
})

describe('the reply to a bad move', () => {
  const [good, blunder, inaccuracy] = moves(['good', 'blunder', 'inaccuracy'])
  const after = { depth: 16, source: 'engine' as const, lines: [{ move: 'd8h4', pv: ['d8h4'], cp: -300 }] }

  it('is the engine’s move after any of your bad moves', () => {
    expect(replyToBadMove(blunder, after, 'b')).toBe('d8h4')
    expect(replyToBadMove(inaccuracy, after, 'w')).toBe('d8h4')
    expect(replyToBadMove(good, after, 'w')).toBeUndefined()
  })

  it('leaves out the opponent’s moves, whose best reply is yours to find', () => {
    expect(replyToBadMove(blunder, after, 'w')).toBeUndefined()
    expect(replyToBadMove(blunder, after, null)).toBe('d8h4')
  })

  it('has nothing to show without a score or once the game is over', () => {
    expect(replyToBadMove(blunder, undefined, 'b')).toBeUndefined()
    expect(replyToBadMove(blunder, { depth: 0, source: 'terminal', lines: [{ move: '', pv: [], mate: 0 }] }, 'b')).toBeUndefined()
  })
})

describe('retry verdicts', () => {
  it('counts excellent or better as solved and good as close', () => {
    expect(retryVerdict('best')).toBe('solved')
    expect(retryVerdict('excellent')).toBe('solved')
    expect(retryVerdict('great')).toBe('solved')
    expect(retryVerdict('good')).toBe('close')
    expect(retryVerdict('inaccuracy')).toBe('wrong')
    expect(retryVerdict('blunder')).toBe('wrong')
  })

  it('keeps the answer out of the reason', () => {
    expect(withoutAnswer('Bxf7 hangs your bishop on f7. Best was Nf3.', 'Nf3')).toBe('Bxf7 hangs your bishop on f7.')
    expect(withoutAnswer('h3 misses a fork with Nd5.', 'Nd5')).toBe('h3 misses a fork.')
    expect(withoutAnswer('h3 misses a chance to win material with Nd5.', 'Nd5')).toBe('h3 misses a chance to win material.')
    expect(withoutAnswer('Qd2 is a good move.', undefined)).toBe('Qd2 is a good move.')
  })
})

describe('why the best move is best', () => {
  it('comes from the note, whichever way it was put', () => {
    expect(whyBest('a3 is an inaccuracy. Best was O-O, which gets the king safe.', 'O-O')).toBe(', which gets the king safe')
    expect(whyBest('h3 misses a chance to win a rook for a pawn with Bxd4.', 'Bxd4')).toBe(', which wins a rook for a pawn')
    expect(whyBest('h3 misses a chance to queen a pawn with e7.', 'e7')).toBe(', which queens a pawn')
    expect(whyBest('h3 misses a fork of the king and rook with Nc7+.', 'Nc7+')).toBe(', which forks the king and rook')
  })

  it('is empty when the note has no reason', () => {
    expect(whyBest('Nd4 hangs the knight on d4. Best was h3.', 'h3')).toBe('')
    // Notes saved by older versions.
    expect(whyBest('h3 misses a fork with Nd5.', 'Nd5')).toBe('')
    expect(whyBest('Nf3 is the best move.', undefined)).toBe('')
  })
})

describe('leaving the game', () => {
  const game = ['e2e4', 'e7e5', 'g1f3', 'b8c6']

  it('is still the game while a line repeats its moves', () => {
    expect(leftGame(game, 2, [])).toBe(false)
    expect(leftGame(game, 2, ['g1f3', 'b8c6'])).toBe(false)
  })

  it('has left once a move differs, or the game has ended', () => {
    expect(leftGame(game, 2, ['f1c4'])).toBe(true)
    expect(leftGame(game, 2, ['g1f3', 'g8f6', 'f1c4'])).toBe(true)
    expect(leftGame(game, 4, ['f1b5'])).toBe(true)
  })
})

describe('mending an engine line', () => {
  const line = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4']
  /** Reviews of the line's first moves: a class, and for a bad one the line the review found instead. */
  const rated = (...moves: [MoveClass, string[]?][]): MoveReview[] =>
    moves.map(([cls, bestPv], i) => ({ ply: i + 1, cls, uci: line[i], bestUci: bestPv?.[0], bestPv }) as MoveReview)

  it('leaves a line alone while none of its moves is an inaccuracy or worse', () => {
    expect(mendLine(line, rated(['best'], ['excellent'], ['good'], ['best'], ['great']), 1, 10)).toBeNull()
    expect(mendLine(line, [], 1, 10)).toBeNull()
  })

  it('swaps in the review’s line from the first bad move', () => {
    const reviews = rated(['best'], ['best'], ['mistake', ['f1c4', 'g8f6', 'd2d3']], ['inaccuracy', ['g8f6']])
    expect(mendLine(line, reviews, 1, 10)).toEqual(['e2e4', 'e7e5', 'f1c4', 'g8f6', 'd2d3'])
    // No longer than the line may be.
    expect(mendLine(line, reviews, 1, 4)).toEqual(['e2e4', 'e7e5', 'f1c4', 'g8f6'])
  })

  it('waits for the moves before a bad one to be rated', () => {
    const reviews = rated(['best'], ['best'])
    reviews[3] = { cls: 'blunder', uci: line[3], bestUci: 'g8f6', bestPv: ['g8f6'] } as MoveReview
    expect(mendLine(line, reviews, 1, 10)).toBeNull()
  })

  it('keeps the first move, and the moves already played', () => {
    const reviews = rated(['inaccuracy', ['d2d4']], ['mistake', ['c7c5']], ['best'], ['miss', ['g8f6', 'b1c3']])
    // The first move is the one the line is there to show.
    expect(mendLine(line, reviews, 0, 10)).toEqual(['e2e4', 'c7c5'])
    // Two moves are on the board: only the fourth can still change.
    expect(mendLine(line, reviews, 2, 10)).toEqual(['e2e4', 'e7e5', 'g1f3', 'g8f6', 'b1c3'])
    expect(mendLine(line, reviews, 4, 10)).toBeNull()
  })

  it('has nothing to swap in when the review found no other move', () => {
    expect(mendLine(line, rated(['best'], ['mistake']), 1, 10)).toBeNull()
    expect(mendLine(line, rated(['best'], ['mistake', ['e7e5', 'g1f3']]), 1, 10)).toBeNull()
  })
})
