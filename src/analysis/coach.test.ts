import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { errorTheme } from '../stats/errorTheme'
import { NOTES_VERSION, coachText, freshNotes, type CoachInput } from './coach'
import { withoutAnswer } from './guided'
import type { MoveClass, MoveReview } from './types'

/** Moves written in SAN, as the engine gives them. */
function line(fen: string, sans: string): string[] {
  const chess = new Chess(fen)
  return sans.split(' ').map((san) => chess.move(san).lan)
}

/** The note for a move, given how the game goes on after it and the line the engine prefers. */
function note(fen: string, cls: MoveClass, played: string, best: string, extra: Partial<CoachInput> = {}) {
  const moves = line(fen, played)
  const bestPv = line(fen, best)
  const chess = new Chess(fen)
  const m = chess.move(played.split(' ')[0])
  return coachText({
    cls,
    san: m.san,
    color: m.color,
    fenBefore: fen,
    fenAfter: chess.fen(),
    bestSan: best.split(' ')[0],
    bestUci: bestPv[0],
    bestPv,
    replyPv: moves.slice(1),
    epBefore: 0.5,
    epAfter: 0.5,
    ...extra,
  })
}

describe('what a bad move loses', () => {
  // White: Kg1, Re1, Nf3, pawns. Black: Kg8, Rd8, Bb7, pawns.
  const QUIET = '3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25'

  it('names a piece left where it can just be taken', () => {
    expect(note(QUIET, 'blunder', 'Nd4 Rxd4 h3 h6', 'h3 h6')).toBe('Nd4 hangs the knight on d4. Best was h3.')
  })

  it('says so when the piece was already hanging', () => {
    // The bishop on b7 attacks the knight on f3, which only the g2 pawn guards; on e4 nothing does.
    const fen = '6k1/1b3ppp/p7/8/4N3/8/PP3PPP/2R3K1 w - - 0 25'
    expect(note(fen, 'blunder', 'h3 Bxe4 a3 h6', 'Nc5 Bc6 h3 h6')).toBe('h3 leaves the knight on e4 hanging. Best was Nc5, which gets the knight out of danger.')
  })

  it('names the fork it allows', () => {
    const fen = 'r7/p1pk2pp/8/3N4/8/8/PP3PPP/6K1 b - - 0 25'
    expect(note(fen, 'blunder', 'Ke8 Nxc7+ Kd7 Nxa8 h6 h3 g6', 'Kd6 Nc3 h6 h3 g6')).toBe(
      'Ke8 allows Nxc7+, forking the king and rook. Best was Kd6, which threatens the knight on d5.',
    )
  })

  it("doesn't count a trade the line stops in the middle of", () => {
    // The line ends on Rxd8, with the queen still to take back.
    const fen = '3r1qk1/5ppp/8/8/8/8/5PPP/3R1QK1 b - - 0 25'
    expect(note(fen, 'inaccuracy', 'h6 Rxd8', 'Rxd1 Qxd1 h6')).toBe('h6 is an inaccuracy. Best was Rxd1.')
  })

  it("doesn't count material won straight back further on", () => {
    const fen = '6k1/5ppp/8/1b6/8/3P4/1P3PPP/1R4K1 w - - 0 25'
    // The d3 pawn goes, but the bishop is lost for it in the end.
    expect(note(fen, 'mistake', 'h3 Bxd3 Rd1 h6 f3 g6 g4 f6 Rxd3', 'd4 h6 h3 g6')).not.toMatch(/loses|hang/)
  })

  it('needs more than a pawn to explain a blunder', () => {
    const fen = '6k1/5ppp/8/1b6/8/3P4/1P3PPP/1R4K1 w - - 0 25'
    const pawn = 'h3 Bxd3 Rd1 Bb5 g3 h6'
    expect(note(fen, 'mistake', pawn, 'd4 h6 h3 g6')).toBe('h3 leaves the pawn on d3 hanging. Best was d4, which gets the pawn out of danger.')
    expect(note(fen, 'blunder', pawn, 'd4 h6 h3 g6', { epBefore: 0.8, epAfter: 0.4 })).toBe(
      'White goes from winning to worse. Best was d4, which gets the pawn out of danger.',
    )
  })

  it('still says it hangs when a pawn or two comes back', () => {
    const fen = '6k1/5ppp/2n5/4p3/8/5N2/PP3PPP/6K1 w - - 0 25'
    expect(note(fen, 'blunder', 'Nxe5 Nxe5 f4 Nc6 g3 h6', 'h3 h6 g3 g6')).toBe('Nxe5 hangs the knight on e5. Best was h3.')
  })

  it('says when the move is stalemate', () => {
    expect(note('7k/5K2/8/6Q1/8/8/8/8 w - - 0 60', 'blunder', 'Qg6', 'Qg7#', { mateBefore: undefined })).toMatch(/^Qg6 is stalemate, so the game is drawn\./)
  })
})

describe('what a bad move passes up', () => {
  it('names what the best move wins, and leaves the answer out while you retry', () => {
    const fen = '3r2k1/5ppp/8/8/3r4/4B3/5PPP/3R2K1 w - - 0 25'
    const t = note(fen, 'miss', 'h3 Rxd1+ Kh2 h6', 'Bxd4 h6 h3 g6')
    expect(t).toBe('h3 leaves the rook on d1 hanging. Best was Bxd4, which wins a rook.')
    const quiet = '6k1/5ppp/8/8/3r4/4B3/5PPP/2R3K1 w - - 0 25'
    const u = note(quiet, 'miss', 'h3 Ra4 g3 h6', 'Bxd4 h6 h3 g6')
    expect(u).toBe('h3 misses a chance to win a rook with Bxd4.')
    expect(withoutAnswer(u, 'Bxd4')).toBe('h3 misses a chance to win a rook.')
  })

  it('names the fork', () => {
    const fen = 'r3k3/p4ppp/8/3N4/8/8/PP3PPP/6K1 w - - 0 25'
    expect(note(fen, 'mistake', 'h3 Kd7 g3 h6', 'Nc7+ Kd7 Nxa8 h6 h3 g6')).toBe('h3 misses a fork of the king and rook with Nc7+.')
  })
})

describe('when no material changes hands', () => {
  const OPENING = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4'

  it('says how the game turned and what the better move does', () => {
    expect(note(OPENING, 'mistake', 'a3 a6 h3 h6', 'O-O a6 h3 h6', { epBefore: 0.6, epAfter: 0.5 })).toBe(
      'White goes from better to about equal. Best was O-O, which gets the king safe.',
    )
    expect(note(OPENING, 'mistake', 'a3 a6 h3 h6', 'O-O a6 h3 h6', { epBefore: 0.8, epAfter: 0.65 })).toMatch(/^White goes from winning to only better\./)
    // With the e4 pawn guarded, Nc3 only develops.
    const guarded = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 4 5'
    expect(note(guarded, 'miss', 'a3 a6 h3 h6', 'Nc3 a6 h3 h6', { epBefore: 0.8, epAfter: 0.5 })).toBe(
      'a3 lets Black off. White goes from winning to about equal. Best was Nc3, which develops the knight.',
    )
  })

  it('keeps the whole sentence about the best move hidden while you retry', () => {
    const t = note(OPENING, 'inaccuracy', 'a3 a6 h3 h6', 'O-O a6 h3 h6')
    expect(t).toBe('a3 is an inaccuracy. Best was O-O, which gets the king safe.')
    expect(withoutAnswer(t, 'O-O')).toBe('a3 is an inaccuracy.')
  })

  it('says what the better move protects', () => {
    // The knight on d5 eyes the pawn on c7.
    const fen = 'r5k1/2p2ppp/8/3N4/8/8/5PPP/6K1 b - - 0 25'
    expect(note(fen, 'inaccuracy', 'h6 h3 g6 g3', 'Rc8 h3 h6 g3')).toBe('h6 is an inaccuracy. Best was Rc8, which protects the pawn on c7.')
  })
})

describe('themes read from the notes', () => {
  const theme = (cls: MoveClass, coach: string) => errorTheme({ cls, coach })

  it('sorts the notes this file writes, and the ones saved before', () => {
    expect(theme('blunder', 'Nd4 hangs the knight on d4. Best was h3.')).toBe('hanging')
    expect(theme('blunder', 'h3 leaves the knight on e4 hanging. Best was Nc5.')).toBe('hanging')
    expect(theme('mistake', 'h3 loses a rook for a bishop after Bxf1.')).toBe('hanging')
    expect(theme('blunder', 'Ke8 allows Nxc7+, forking the king and rook.')).toBe('hanging')
    expect(theme('mistake', 'h3 misses a fork of the king and rook with Nc7+.')).toBe('tactics')
    expect(theme('mistake', 'h3 misses a chance to win a rook with Bxd4.')).toBe('tactics')
    expect(theme('blunder', 'Bxf7 hangs your bishop on f7. Best was Nf3.')).toBe('hanging')
    expect(theme('mistake', 'Bd3 loses material. Best was Nf3.')).toBe('hanging')
    expect(theme('mistake', 'White goes from better to about equal. Best was O-O.')).toBeNull()
  })

  it('leaves single pawns out, unless the move is a miss', () => {
    for (const t of ['h3 hangs the pawn on d3.', 'h3 leaves the pawn on d3 hanging.', 'h3 loses the pawn on d3 after Bc4.', 'h3 loses a pawn after Bc4.', 'h3 misses a chance to win a pawn with Bxd4.'])
      expect(theme('mistake', t), t).toBeNull()
    expect(theme('miss', 'h3 misses a chance to win a pawn with Bxd4.')).toBe('tactics')
  })
})

describe('notes in a saved review', () => {
  const fen = '3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25'
  const evalOf = (pv: string[], cp: number): PositionEval => ({ depth: 16, source: 'engine', lines: [{ move: pv[0], pv, cp }] })
  const chess = new Chess(fen)
  const m = chess.move('Nd4')
  const saved = {
    positions: [evalOf(line(fen, 'h3 h6'), 20), evalOf(line(chess.fen(), 'Rxd4 h3 h6'), -500)],
    moves: [
      {
        ply: 1, san: 'Nd4', uci: 'f3d4', color: 'w', fenBefore: fen, fenAfter: m.after, cls: 'blunder', epBefore: 0.5, epAfter: 0.1, accuracy: 5,
        bestUci: 'h2h3', bestSan: 'h3', bestPv: line(fen, 'h3 h6'), coach: 'Nd4 loses material. Best was h3.',
      } as MoveReview,
    ],
  }

  it('gets the current notes when it opens, and nothing else changes', () => {
    const fresh = freshNotes(saved)
    expect(fresh.moves).toEqual([{ ...saved.moves[0], coach: 'Nd4 hangs the knight on d4. Best was h3.' }])
    expect(saved.moves[0].coach).toBe('Nd4 loses material. Best was h3.')
    expect(fresh.notes).toBe(NOTES_VERSION)
    expect(freshNotes(fresh)).toBe(fresh)
  })
})
