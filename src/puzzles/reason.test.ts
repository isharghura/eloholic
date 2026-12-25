import { describe, expect, it } from 'vitest'
import { puzzleReason } from './reason'

const why = (fen: string, moves: string, themes: string) => puzzleReason({ fen, solution: moves.split(' '), themes: themes.split(' ') })

describe('why a puzzle works', () => {
  it('says how a mate comes about', () => {
    expect(why('6k1/2Q3pp/8/5p2/1p6/N4P2/KP4PP/3q4 b - - 1 34', 'b4b3', '')).toBe('b3# is mate.')
    expect(why('8/2Q2ppk/1B5p/4p3/1P2P3/8/1q3PPP/R5K1 b - - 3 35', 'b2a1 c7c1 a1c1', 'backRankMate hangingPiece')).toBe(
      'Qxa1+ forces mate in 2. A back-rank mate: the king is stuck behind its own pawns.',
    )
  })

  it('says what a fork wins, and leaves the theme at that', () => {
    expect(why('5k2/8/p4n2/4RPN1/1p1P1r2/7K/8/8 w - - 0 43', 'g5e6 f8f7 e6f4', 'fork pin')).toBe('Ne6+ forks the king and rook and wins a rook.')
  })

  it('says what the line wins, and the idea behind it', () => {
    expect(why('r4rk1/pp4pp/2p2p2/4pq2/7B/3P1B2/PPP2Q2/R4K2 w - - 0 25', 'f3d5 c6d5 f2f5', 'discoveredAttack')).toBe(
      'Bd5+ wins a queen for a bishop. A discovered attack: one piece moves and opens the way for the one behind it.',
    )
  })

  it('only calls a first move quiet when it is', () => {
    const quiet = 'No check and no capture, which makes it easy to miss.'
    expect(why('6k1/5pp1/1P2p3/1r4rp/8/1R6/5P2/2R2K2 w - - 1 39', 'c1b1 b5b6 b3b6', 'quietMove')).toBe(`Rcb1 wins a rook for a pawn. ${quiet}`)
    expect(why('8/7p/6k1/p5P1/8/1P3K2/P3r3/8 w - - 0 42', 'f3e2 g6g5 a2a4 g5f4 b3b4 f4e5 b4b5', 'defensiveMove quietMove')).toBe('Kxe2 wins a rook for a pawn.')
  })

  it('says nothing when there is nothing definite to say', () => {
    expect(why('8/4k3/6p1/p1PK4/6P1/8/8/8 w - - 1 50', 'd5c4 e7d7 c4b5', '')).toBeNull()
  })
})
