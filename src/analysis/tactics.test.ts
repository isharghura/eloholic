import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import type { PositionEval } from '../engine/types'
import { lookFrom, noteFor } from './coach'
import { terminalEval } from './reviewGame'
import { tacticsIn } from './tactics'
import type { MoveClass, MoveReview } from './types'

/** The engine's line from a position, in SAN, as an evaluation. One that ends in mate scores as that mate. */
function evalOf(fen: string, sans: string): PositionEval {
  const chess = new Chess(fen)
  const white = chess.turn() === 'w'
  const pv = sans.split(' ').map((san) => chess.move(san).lan)
  const mover = pv.length % 2 === 1 ? 1 : -1
  const score = sans.endsWith('#') ? { mate: mover * (white ? 1 : -1) * Math.ceil(pv.length / 2) } : { cp: 0 }
  return { depth: 16, source: 'engine', lines: [{ move: pv[0], pv, ...score }] }
}

/** A move with its label, and the engine's line from the position it was played in. */
type Step = [san: string, cls: MoveClass, line: string]

/** The tactics in a few moves: "w found: wins a knight". `end` is the engine's line after the last. */
function tactics(fen: string, steps: Step[], end?: string, second = (pe: PositionEval) => pe): string[] {
  const chess = new Chess(fen)
  const moves = steps.map(([san, cls], i): MoveReview => {
    const m = chess.move(san)
    return { ply: i + 1, san: m.san, uci: m.lan, color: m.color, fenBefore: m.before, fenAfter: m.after, cls, epBefore: 0.5, epAfter: 0.5, accuracy: 50, coach: '' }
  })
  const positions = [...moves.map((m, i) => evalOf(m.fenBefore, steps[i][2])), terminalEval(chess.fen()) ?? evalOf(chess.fen(), end!)]
  const reviewed = moves.map((m, i) => {
    const [bestUci] = positions[i].lines[0].pv
    const bestSan = steps[i][2].split(' ')[0]
    const full = { ...m, bestUci, bestSan, bestPv: positions[i].lines[0].pv }
    const looked = { ...full, look: lookFrom(full, second(positions[i]), second(positions[i + 1])) }
    return { ...looked, coach: noteFor(looked, positions[i], positions[i + 1], moves[i - 1]) }
  })
  return tacticsIn(reviewed, positions).map((t) => `${t.move.san} ${t.kind}: ${t.what}`)
}

// The knight on d5 forks king and rook from c7.
const FORK = 'r3k3/p4ppp/8/3N4/8/8/PP3PPP/6K1 w - - 0 25'
const FORK_LINE = 'Nc7+ Kd7 Nxa8 h6 h3 g6'
const QUIET = '3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25'

describe('tactics in a game', () => {
  it('counts a fork once, not again when it takes the piece', () => {
    const fork: Step[] = [
      ['Nc7+', 'great', FORK_LINE],
      ['Kd7', 'best', 'Kd7 Nxa8 h6 h3 g6'],
      ['Nxa8', 'best', 'Nxa8 h6 h3 g6'],
    ]
    expect(tactics(FORK, fork, 'h6 h3 g6')).toEqual(['Nc7+ found: forks the king and rook'])
    // Even when the other side slips in between.
    fork[1] = ['Kd8', 'inaccuracy', 'Kd7 Nxa8 h6 h3 g6']
    expect(tactics(FORK, fork, 'h6 h3 g6')).toEqual(['Nc7+ found: forks the king and rook'])
  })

  it('counts a fork missed, and one allowed', () => {
    expect(tactics(FORK, [['h3', 'mistake', FORK_LINE]], 'Kd7 g3 h6')).toEqual(['h3 missed: misses a fork of the king and rook with Nc7+'])
    const allowed = 'r7/p1pk2pp/8/3N4/8/8/PP3PPP/6K1 b - - 0 25'
    expect(tactics(allowed, [['Ke8', 'blunder', 'Kd6 Nc3 h6 h3 g6']], 'Nxc7+ Kd7 Nxa8 h6 h3 g6')).toEqual(['Ke8 allowed: allows Nxc7+, forking the king and rook'])
  })

  it('leaves out a fork the second search doesn’t see', () => {
    const quiet = (pe: PositionEval) => ({ ...pe, lines: [{ ...pe.lines[0], pv: pe.lines[0].pv.slice(0, 1) }] })
    expect(tactics(FORK, [['Nc7+', 'great', FORK_LINE]], 'Kd7 Nxa8 h6 h3 g6', quiet)).toEqual([])
  })

  it('puts a piece left to be taken on its own line, and credits taking it', () => {
    expect(tactics(QUIET, [['Nd4', 'blunder', 'h3 h6'], ['Rxd4', 'best', 'Rxd4 h3 h6']], 'h3 h6')).toEqual(['Nd4 hanging: hangs the knight on d4', 'Rxd4 found: wins a knight'])
    // The knight took a pawn first, so taking it is also taking back.
    const pawn = '6k1/5ppp/2n5/4p3/8/5N2/PP3PPP/6K1 w - - 0 25'
    expect(tactics(pawn, [['Nxe5', 'blunder', 'h3 h6 g3 g6'], ['Nxe5', 'best', 'Nxe5 h3 h6']], 'h3 h6')).toEqual([
      'Nxe5 hanging: hangs the knight on e5',
      'Nxe5 found: takes the knight left hanging',
    ])
  })

  it('leaves out trades', () => {
    // Knight for knight on one square.
    const same = '6k1/5ppp/8/4n3/8/5N2/5PPP/6K1 b - - 0 25'
    expect(tactics(same, [['Nxf3+', 'best', 'Nxf3+ gxf3 h6'], ['gxf3', 'best', 'gxf3 h6 h3']], 'h6 h3')).toEqual([])
    // Rook for rook in two corners.
    const corners = 'r5k1/5ppp/8/3B4/3b4/8/5PPP/R5K1 b - - 0 25'
    expect(tactics(corners, [['Bxa1', 'best', 'Bxa1 Bxa8 h6'], ['Bxa8', 'best', 'Bxa8 h6 h3']], 'h6 h3')).toEqual([])
  })

  it('leaves out pawns', () => {
    const fen = '6k1/5ppp/8/1b6/8/3P4/1P3PPP/1R4K1 w - - 0 25'
    expect(tactics(fen, [['h3', 'mistake', 'd4 h6 h3 g6'], ['Bxd3', 'best', 'Bxd3 Rd1 Bb5 g3 h6']], 'Rd1 Bb5 g3 h6')).toEqual([])
  })

  it('counts a piece won along with a pawn', () => {
    // The rook takes the knight, then the pawn behind it.
    const fen = '6k1/p4ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 30'
    expect(tactics(fen, [['Rxd5', 'best', 'Rxd5 h6 Ra5 g6 Rxa7 Kg7']], 'h6 Ra5 g6 Rxa7 Kg7')).toEqual(['Rxd5 found: wins a knight and a pawn'])
  })

  it('credits a brilliant sacrifice, and not the one who accepts it', () => {
    expect(tactics(QUIET, [['Nd4', 'brilliant', 'Nd4 Rxd4 h3 h6'], ['Rxd4', 'best', 'Rxd4 h3 h6']], 'h3 h6')).toEqual(['Nd4 found: gives up the knight on d4'])
  })

  describe('mates', () => {
    const MATE = '6k1/5ppp/3r4/8/8/8/5PPP/R5K1 w - - 0 30'

    it('count once, however many moves they take', () => {
      const mate: Step[] = [
        ['Ra8+', 'best', 'Ra8+ Rd8 Rxd8#'],
        ['Rd8', 'forced', 'Rd8 Rxd8#'],
        ['Rxd8#', 'best', 'Rxd8#'],
      ]
      expect(tactics(MATE, mate)).toEqual(['Ra8+ found: forces mate in 1'])
    })

    it('are missed by one side and allowed by the other', () => {
      const fen = '6k1/5ppp/3r4/8/8/8/5PPP/R5K1 b - - 0 30'
      const steps: Step[] = [
        ['Rd2', 'blunder', 'h6 h3'],
        ['h3', 'miss', 'Ra8+ Rd8 Rxd8#'],
      ]
      expect(tactics(fen, steps, 'h6 g3')).toEqual(['Rd2 allowed: allows mate in 2', 'h3 missed: misses mate in 2'])
    })

    it('only count when they’re short', () => {
      const m = new Chess(MATE).move('Ra8+')
      const review = (mate: number) => {
        const [before, after] = [evalOf(m.before, 'Ra8+ Rd8'), evalOf(m.after, 'Rd8 Rxd8#')]
        after.lines[0].mate = mate
        return tacticsIn([{ ply: 1, san: m.san, uci: m.lan, color: 'w', fenBefore: m.before, fenAfter: m.after, cls: 'best', epBefore: 1, epAfter: 1, accuracy: 100, coach: '' }], [before, after])
      }
      expect(review(5)).toHaveLength(1)
      expect(review(6)).toHaveLength(0)
    })
  })

  it('has nothing to say without the evaluations', () => {
    const m = new Chess(FORK).move('Nc7+')
    expect(tacticsIn([{ ply: 1, san: m.san, uci: m.lan, color: 'w', fenBefore: m.before, fenAfter: m.after, cls: 'great', epBefore: 1, epAfter: 1, accuracy: 100, coach: '' }], [])).toEqual([])
  })
})
