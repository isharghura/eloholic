import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { errorTheme } from '../stats/errorTheme'
import { NOTES_VERSION, coachText, freshNotes, lookFrom, noteFor, wantsLook, type CoachInput } from './coach'
import { withoutAnswer } from './guided'
import type { MoveClass, MoveReview, SecondLook } from './types'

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
    expect(note(OPENING, 'mistake', 'a3 a6 h3 h6', 'O-O a6 h3 h6', { epBefore: 0.65, epAfter: 0.5 })).toBe(
      'White goes from better to about equal. Best was O-O, which gets the king safe.',
    )
    // Just over the line between the two isn't a change worth telling.
    expect(note(OPENING, 'mistake', 'a3 a6 h3 h6', 'O-O a6 h3 h6', { epBefore: 0.6, epAfter: 0.54 })).toMatch(/^a3 is a mistake\./)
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

describe('what a bad move lets the opponent do', () => {
  const AFTER_E6 = 'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'

  it('names the reply and what it hits', () => {
    expect(note(AFTER_E6, 'inaccuracy', 'Bc4 d5 exd5 exd5 Bb3 Nf6', 'd4 d5 Nc3 Nf6')).toBe('Bc4 allows d5, which threatens the bishop on c4. Best was d4.')
  })

  it('leaves out a threat the best move allows too', () => {
    // The bishop is on c4 already, whatever White plays.
    const fen = 'rnbqkbnr/pppp1pp1/4p2p/8/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 3'
    expect(note(fen, 'inaccuracy', 'h3 d5 exd5 exd5 Bb3 Nf6', 'a3 d5 exd5 exd5 Bb3 Nf6')).toBe('h3 is an inaccuracy. Best was a3.')
  })

  it('leaves out a piece that is taken straight off', () => {
    // ...d5 hits the bishop, but exd5 takes the pawn for good.
    const fen = 'rnbqkbnr/ppp2ppp/3p4/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2'
    expect(note(fen, 'inaccuracy', 'Bc4 d5 exd5 a6 h3 h6', 'd4 a6 h3 h6')).toBe('Bc4 is an inaccuracy. Best was d4.')
  })

  it('says when the threat is mate', () => {
    // The bishop on d3 looks at h7: with the queen on h5 too, Qxh7 is mate.
    const fen = 'r4rk1/pbq2ppp/1p6/8/8/3B4/PPP2PPP/R2Q1RK1 b - - 0 15'
    expect(note(fen, 'mistake', 'a6 Qh5 g6 Qg4', 'g6 c3 Rfe8 Qg4')).toBe('a6 allows Qh5, which threatens mate. Best was g6.')
  })
})

describe('what a good move does', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  /** The note for the engine's own move. */
  const good = (fen: string, played: string, extra: Partial<CoachInput> = {}, cls: MoveClass = 'best') => {
    const chess = new Chess(fen)
    const m = chess.move(played.split(' ')[0])
    return coachText({ cls, san: m.san, color: m.color, fenBefore: fen, fenAfter: chess.fen(), replyPv: line(fen, played).slice(1), epBefore: 0.5, epAfter: 0.5, ...extra })
  }

  it('says it in a few words', () => {
    expect(good(START, 'Nf3 d5 d4 Nf6')).toBe('Nf3 develops the knight.')
    expect(good('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 4 5', 'O-O a6 h3 h6')).toBe('O-O gets the king safe.')
    expect(good('rnbqkbnr/ppp2ppp/8/3pp3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 3', 'Nxe5 Nf6 d4 Be7')).toBe('Nxe5 wins a pawn.')
    expect(good('rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2', 'Qxd5 Nc3 Qd8 d4', { takesBack: true })).toBe('Qxd5 takes back the pawn.')
    expect(good('rnbqkbnr/ppp1pppp/8/8/8/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4', 'Nf3 Nf6 d4 Bg4', {}, 'excellent')).toBe('Nf3 develops the knight.')
    expect(good('r1bqkbnr/ppp2ppp/2np4/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'Bxc6+ bxc6 d4 exd4')).toBe('Bxc6+ trades a bishop for a knight.')
    expect(good('6k1/5ppp/8/2n5/8/8/3P1PPP/6K1 w - - 0 30', 'd4 Nd7 h3 h6')).toBe('d4 threatens the knight on c5.')
  })

  it('stays plain when nothing stands out, or the line is missing', () => {
    expect(good('6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30', 'h3 h6 g3 g6')).toBe('h3 is the best move.')
    expect(good('6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30', 'h3 h6 g3 g6', {}, 'excellent')).toBe('h3 is excellent.')
    expect(good(START, 'Nf3 d5', { replyPv: undefined })).toBe('Nf3 is the best move.')
  })

  it('says how the rest compare with a great move', () => {
    expect(good(START, 'Nf3 d5', { epAfter: 0.8, epSecond: 0.5 }, 'great')).toBe('Nf3! The only good move here. Anything else leaves White about equal.')
    expect(good(START, 'Nf3 d5', { epAfter: 0.8, epSecond: 0.65 }, 'great')).toBe('Nf3! The only good move here. Anything else leaves White better, but not winning.')
    expect(good(START, 'Nf3 d5', { epAfter: 0.8, epSecond: 0.78 }, 'great')).toBe('Nf3! Clearly the best move here.')
    expect(good(START, 'Nf3 d5', { epAfter: 0.6, epSecond: 0.55 }, 'great')).toBe('Nf3! Clearly the best move here.')
  })

  it('says what a brilliant move gives up, and why it can\'t be taken', () => {
    const say = (fen: string, played: string, extra: Partial<CoachInput> = {}) => good(fen, played, extra, 'brilliant')
    // The engine's line takes the piece: say what comes next.
    const give = '6k1/5ppp/4p3/8/2B5/8/5PPP/6K1 w - - 0 30'
    expect(say(give, 'Bxe6 fxe6 h3 h6')).toBe('Bxe6 gives up the bishop on e6.')
    expect(say(give, 'Bxe6 fxe6 h3 h6', { epAfter: 0.9 })).toBe('Bxe6 gives up the bishop on e6. If fxe6, h3 and White is winning.')
    expect(say(give, 'Bxe6 fxe6 h3 h6', { mateAfter: 4 })).toBe('Bxe6 gives up the bishop on e6. If fxe6, h3 forces mate in 4.')
    // A queen for two rooks counts as even: say who is winning, too.
    const rooks = '2r4r/3n1pk1/p3p1p1/1p1p2q1/1P1P4/2NQ4/P1P4P/4R1RK b - - 2 22'
    expect(say(rooks, 'Rxh2+ Kxh2 Rh8+ Qh3 Rxh3+ Kxh3 Qf5+ Kh2 Qf2+ Kh3', { epAfter: 0.93 })).toBe('Rxh2+ gives up the rook on h2. If Kxh2, Rh8+ wins the queen, and Black is winning.')
    // It doesn't: show what taking would lose, when that's certain.
    expect(say('2r3k1/5ppp/8/8/3Q4/8/5PPP/3R2K1 w - - 0 30', 'Qc5 Rb8 h3 h6')).toBe('Qc5 gives up the queen on c5. If Rxc5, Rd8# is mate.')
    expect(say(give, 'Bxe6 Kf8 h3 h6')).toBe('Bxe6 gives up the bishop on e6. Black does best to leave it alone.')
    expect(say('2r3k1/5ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 30', 'Qd8+ Rxd8 Rxd8#')).toBe('Qd8+ gives up the queen on d8. If Rxd8, Rxd8# is mate.')
    // Nothing is given up, or the line is missing.
    expect(say('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 30', 'Qd7 h6')).toBe('Qd7 is a brilliant sacrifice.')
    expect(say(give, 'Bxe6 fxe6', { replyPv: undefined, mateAfter: 4 })).toBe('Bxe6 gives up the bishop on e6 and forces mate in 4.')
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
    expect(theme('mistake', 'Bc4 allows d5, which threatens the bishop on c4. Best was d4.')).toBeNull()
    expect(theme('great', 'Nf3! The only good move here. Anything else leaves White worse.')).toBeNull()
    expect(theme('best', 'Bxd4 wins a rook.')).toBeNull()
  })

  it('leaves single pawns out, unless the move is a miss', () => {
    for (const t of ['h3 hangs the pawn on d3.', 'h3 leaves the pawn on d3 hanging.', 'h3 loses the pawn on d3 after Bc4.', 'h3 loses a pawn after Bc4.', 'h3 misses a chance to win a pawn with Bxd4.'])
      expect(theme('mistake', t), t).toBeNull()
    expect(theme('miss', 'h3 misses a chance to win a pawn with Bxd4.')).toBe('tactics')
  })
})

describe('a piece the opponent just took', () => {
  // Black's knight has taken on f3: the queen and the g-pawn can both take back.
  const TAKEN = '6k1/5ppp/8/8/8/5n2/5PPP/3Q2K1 w - - 0 30'

  it("isn't won by taking back", () => {
    expect(note(TAKEN, 'mistake', 'Kh1 Nd4 h3 h6', 'Qxf3 h6 h3 g6', { bestTakesBack: 'knight' })).toBe('Kh1 misses a chance to take back the knight with Qxf3.')
    expect(note(TAKEN, 'mistake', 'gxf3 h6 h3 g6', 'Qxf3 h6 h3 g6', { bestTakesBack: 'knight', takesBack: true })).toBe('gxf3 is a mistake. Best was Qxf3.')
    // Taking with the rook loses it for the knight.
    const wrong = '3r2k1/5ppp/8/8/8/3n4/4PPPP/3R1QK1 w - - 0 30'
    expect(note(wrong, 'mistake', 'Rxd3 Rxd3 h3 h6', 'exd3 h6 h3 g6', { bestTakesBack: 'knight', takesBack: true })).toMatch(/ Best was exd3\.$/)
  })
})

describe('a second look', () => {
  const QUIET = '3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25'
  const look = (fen: string, played: string, best: string, extra: Partial<SecondLook> = {}): { look: SecondLook } => ({
    look: { reply: line(fen, played).slice(1), best: line(fen, best), epBefore: 0.5, epAfter: 0.5, ...extra },
  })

  it('keeps a claim both searches show', () => {
    expect(note(QUIET, 'blunder', 'Nd4 Rxd4 h3 h6', 'h3 h6', look(QUIET, 'Nd4 Rxd4 g3 h6', 'h3 h6'))).toBe('Nd4 hangs the knight on d4. Best was h3.')
  })

  it("drops one the second doesn't", () => {
    expect(note(QUIET, 'blunder', 'Nd4 Rxd4 h3 h6', 'h3 h6', look(QUIET, 'Nd4 h6 Nf3 g6', 'h3 h6'))).toBe('Nd4 is a blunder. Best was h3.')
    const turned = { epBefore: 0.8, epAfter: 0.5 }
    const say = (second: object) => note(QUIET, 'mistake', 'g3 h6 h3 g6', 'h3 h6', { ...turned, ...look(QUIET, 'g3 h6 h3 g6', 'h3 h6', second) })
    expect(say(turned)).toMatch(/^White goes from winning to about equal\./)
    expect(say({ epBefore: 0.7, epAfter: 0.5 })).toMatch(/^g3 is a mistake\./)
  })

  it('names what is lost only when both lose the same', () => {
    // The knight goes either way, but in one line a pawn comes with it.
    const fen = '3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25'
    const both = note(fen, 'blunder', 'h3 Bxf3 gxf3 Rd2 b3 Rxa2', 'Ne5 h6', look(fen, 'h3 Bxf3 gxf3 Rd2 Re8#', 'Ne5 h6'))
    expect(both).not.toMatch(/loses a |hangs/)
  })

  it('calls a move the only good one only when both do', () => {
    const say = (epSecond: number) => {
      const chess = new Chess(QUIET)
      const m = chess.move('h3')
      return coachText({ cls: 'great', san: m.san, color: m.color, fenBefore: QUIET, fenAfter: m.after, epAfter: 0.8, epSecond: 0.5, look: { best: [], reply: [], epAfter: 0.8, epSecond } })
    }
    expect(say(0.5)).toBe('h3! The only good move here. Anything else leaves White about equal.')
    expect(say(0.78)).toBe('h3! Clearly the best move here.')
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
    // What the engine's lines say waits for a second look.
    expect(fresh.moves).toEqual([{ ...saved.moves[0], coach: 'Nd4 is a blunder. Best was h3.' }])
    const [before, after] = saved.positions
    expect(wantsLook(fresh.moves[0], before, after)).toBe(true)
    const looked = { ...fresh.moves[0], look: lookFrom(fresh.moves[0], before, after) }
    expect(noteFor(looked, before, after)).toBe('Nd4 hangs the knight on d4. Best was h3.')
    expect(wantsLook(looked, before, after)).toBe(false)
    expect(saved.moves[0].coach).toBe('Nd4 loses material. Best was h3.')
    expect(fresh.notes).toBe(NOTES_VERSION)
    expect(freshNotes(fresh)).toBe(fresh)
    // Notes from an earlier version of the rules are rewritten too.
    expect(freshNotes({ ...saved, notes: NOTES_VERSION - 1 }).moves).toEqual(fresh.moves)
  })

  it('knows a recapture from the move before it', () => {
    const start = '6k1/5ppp/2p5/3p4/4P3/2N5/5PPP/6K1 w - - 0 30'
    const game = new Chess(start)
    const played = ['exd5', 'cxd5'].map((san) => game.move(san))
    const moves = played.map(
      (p, i) =>
        ({
          ply: i + 1, san: p.san, uci: p.lan, color: p.color, fenBefore: p.before, fenAfter: p.after, cls: 'best', epBefore: 0.5, epAfter: 0.5, accuracy: 100,
          bestUci: p.lan, bestSan: p.san, bestPv: [p.lan], coach: '',
        }) as MoveReview,
    )
    const positions = [evalOf(['e4d5', 'c6d5', 'c3d5'], 90), evalOf(['c6d5', 'c3d5'], 90), evalOf(['c3d5'], 90)]
    expect(freshNotes({ positions, moves }).moves[1].coach).toBe('cxd5 takes back the pawn.')
  })
})
