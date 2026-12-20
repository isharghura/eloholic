import { Chess } from 'chess.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { OPERA } from '../analysis/fixtures'
import { buildReview, parseGame, terminalEval } from '../analysis/reviewGame'
import type { PositionEval } from '../engine/types'
import { loadBook } from '../openings/book'
import { compactPgn, decodeShare, encodeShare, packLine, unpackLine } from './share'

/** Deterministic pseudo-random numbers so the fake evals look like real, poorly-compressible ones. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
}

function randomLine(fen: string, plies: number, rand: () => number): string[] {
  const c = new Chess(fen)
  const out: string[] = []
  for (let i = 0; i < plies; i++) {
    const moves = c.moves({ verbose: true })
    if (!moves.length) break
    const m = moves[Math.floor(rand() * moves.length)]
    c.move(m)
    out.push(m.from + m.to + (m.promotion ?? ''))
  }
  return out
}

function fakeEvals(fens: string[], seed = 1): PositionEval[] {
  const rand = rng(seed)
  return fens.map((fen) => {
    const term = terminalEval(fen)
    if (term) return term
    const pv = randomLine(fen, 12, rand)
    const alt = randomLine(fen, 1, rand)
    const cp = Math.round((rand() - 0.5) * 900)
    const lines: PositionEval['lines'] = [{ move: pv[0], pv, cp }]
    if (alt[0] && alt[0] !== pv[0]) lines.push({ move: alt[0], pv: alt, cp: cp - Math.round(rand() * 200) })
    if (rand() < 0.05) lines[0] = { ...lines[0], cp: undefined, mate: rand() < 0.5 ? 3 : -2 }
    return { depth: 16, source: 'engine', lines }
  })
}

describe('share links', () => {
  beforeAll(() => loadBook())

  it('strips clocks, comments and extra headers', () => {
    const pgn = `[Event "Live"]\n[Site "Chess.com"]\n[White "a"]\n[Black "b"]\n[Result "1-0"]\n[ECOUrl "https://x"]\n\n1. e4 {[%clk 0:03:00]} e5 {[%clk 0:03:00]} 1-0`
    const out = compactPgn(pgn)
    expect(out).not.toContain('clk')
    expect(out).not.toContain('ECOUrl')
    expect(out).toContain('[White "a"]')
    expect(out).toMatch(/1\. e4 e5/)
  })

  it('round-trips a reviewed game and gives identical classifications', async () => {
    const game = parseGame(OPERA)
    const evals = fakeEvals(game.fens)
    const frag = await encodeShare({ pgn: OPERA, positions: evals, orientation: 'black', ply: 31, depth: 16 })
    expect(frag).toMatch(/^[A-Za-z0-9_-]+$/)

    const back = await decodeShare('#' + frag)
    expect(back.orientation).toBe('black')
    expect(back.ply).toBe(31)
    expect(back.depth).toBe(16)
    expect(back.positions).toHaveLength(game.fens.length)
    // The final position is checkmate and is rebuilt as a terminal eval.
    expect(back.positions!.at(-1)!.source).toBe('terminal')

    const original = buildReview(game, evals)
    const shared = buildReview(parseGame(back.pgn), back.positions!)
    expect(shared.moves.map((m) => m.cls)).toEqual(original.moves.map((m) => m.cls))
    expect(shared.summary.accuracy).toEqual(original.summary.accuracy)
    expect(shared.moves.map((m) => m.bestSan)).toEqual(original.moves.map((m) => m.bestSan))
  })

  it('keeps mate scores', async () => {
    const game = parseGame(OPERA)
    const evals = fakeEvals(game.fens, 7)
    evals[3] = { depth: 16, source: 'engine', lines: [{ move: 'b8c6', pv: ['b8c6'], mate: -4 }] }
    const back = await decodeShare(await encodeShare({ pgn: OPERA, positions: evals }))
    expect(back.positions![3].lines[0].mate).toBe(-4)
    expect(back.positions![3].lines[0].cp).toBeUndefined()
  })

  it('supports PGN-only links', async () => {
    const back = await decodeShare(await encodeShare({ pgn: OPERA }))
    expect(back.positions).toBeUndefined()
    expect(back.pgn).toContain('Qb8+')
  })

  it('keeps an 80-move game link short enough to paste anywhere', async () => {
    const rand = rng(42)
    const c = new Chess()
    for (let i = 0; i < 160 && !c.isGameOver(); i++) {
      const moves = c.moves()
      c.move(moves[Math.floor(rand() * moves.length)])
    }
    const game = parseGame(c.pgn())
    const frag = await encodeShare({ pgn: c.pgn(), positions: fakeEvals(game.fens, 3) })
    expect(frag.length).toBeLessThan(8000)
    // Playing 160 random moves with chess.js takes ~5 s on CI's shared runners.
  }, 30_000)

  it('packs moves from positions with more than 180 legal moves', () => {
    // The position with the most legal moves known (218).
    const fen = 'R6R/3Q4/1Q4Q1/4Q3/2Q4Q/Q4Q2/pp1Q4/kBNN1KB1 w - - 0 1'
    const c = new Chess(fen)
    const all = c.moves({ verbose: true }).map((m) => m.from + m.to)
    expect(all.length).toBe(218)
    const sorted = [...all].sort()
    // First, around both escape boundaries, and last.
    for (const i of [0, 89, 90, 179, 180, 217]) expect(unpackLine(fen, packLine(fen, [sorted[i]]))).toEqual([sorted[i]])
  })

  it('rejects damaged links', async () => {
    await expect(decodeShare('#not-a-real-link')).rejects.toThrow()
    await expect(decodeShare('')).rejects.toThrow()
  })
})
