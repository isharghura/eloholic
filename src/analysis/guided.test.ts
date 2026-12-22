import { describe, expect, it } from 'vitest'
import { isStop, leftGame, nextStop, retryVerdict, showsBestInLine, withoutAnswer } from './guided'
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

describe('the best move in a retry line', () => {
  it('shows the reply to your move', () => {
    expect(showsBestInLine(1, 8)).toBe(true)
    expect(showsBestInLine(3, 8)).toBe(true)
  })

  it('leaves your own next moves to guess', () => {
    expect(showsBestInLine(0, 8)).toBe(false)
    expect(showsBestInLine(2, 8)).toBe(false)
  })

  it('shows either side its move once the line has ended', () => {
    expect(showsBestInLine(8, 8)).toBe(true)
    expect(showsBestInLine(1, 1)).toBe(true)
  })
})
