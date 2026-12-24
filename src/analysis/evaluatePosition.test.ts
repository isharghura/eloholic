import { Chess } from 'chess.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EvalCacheRecord } from '../db/db'
import type { EngineLine } from '../engine/types'

const saved = new Map<string, EvalCacheRecord>()
vi.mock('../db/db', () => ({
  db: {
    evalCache: {
      get: async (key: string) => saved.get(key),
      put: async (r: EvalCacheRecord) => void saved.set(r.key, r),
    },
  },
}))
const { buildReview, evaluatePosition, parseGame, reviewGame } = await import('./reviewGame')

const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3'
const line = (multipv: number, depth: number, cp: number): EngineLine => ({ multipv, depth, score: { cp }, pv: ['g8f6'] })
const settings = (answers: EngineLine[][]) => {
  const search = vi.fn(async () => answers.shift() ?? [])
  return { engine: { flavor: 'lite-single', search }, depth: 16 }
}

describe('evaluatePosition', () => {
  beforeEach(() => saved.clear())

  it('never saves the score of a search that was stopped early', async () => {
    // Stopped partway through depth 16: the first line got there, the second did not.
    const s = settings([[line(1, 16, -19), line(2, 15, -42)], [], [line(1, 16, -25), line(2, 16, -30)]])
    await expect(evaluatePosition(FEN, s)).rejects.toThrow(/stopped/)
    await expect(evaluatePosition(FEN, s)).rejects.toThrow(/stopped/)
    expect(saved.size).toBe(0)
    expect((await evaluatePosition(FEN, s)).lines[0].cp).toBe(25)
    expect((await evaluatePosition(FEN, s)).lines[0].cp).toBe(25)
    expect(s.engine.search).toHaveBeenCalledTimes(3)
  })

  it('searches a position again when the halfmove clock differs', async () => {
    const s = settings([[line(1, 16, -80)], [line(1, 16, -10)]])
    const later = FEN.replace(' 3 3', ' 60 40')
    expect((await evaluatePosition(FEN, s)).lines[0].cp).toBe(80)
    expect((await evaluatePosition(later, s)).lines[0].cp).toBe(10)
    // Only the move number differs: the saved score still holds.
    expect((await evaluatePosition(FEN.replace(' 3 3', ' 3 9'), s)).lines[0].cp).toBe(80)
  })
})

describe('a game that repeats positions', () => {
  beforeEach(() => saved.clear())

  // Two kings and a blocked pawn pair: 1.Kd2 Kd7 2.Ke2 Ke7 comes back to the start twice.
  const game = (result: string) =>
    parseGame(
      `[SetUp "1"]\n[FEN "8/4k3/3p4/3P4/8/8/4K3/8 w - - 0 40"]\n[Result "${result}"]\n\n` +
        `40. Kd2 Kd7 41. Ke2 Ke7 42. Kd2 Kd7 43. Ke2 Ke7 ${result}`,
    )
  /** An engine whose score drifts with the 50-move counter, as Stockfish's does, and changes with depth. */
  const drifting = () => {
    const search = vi.fn(async ({ fen, depth }: { fen: string; depth: number }): Promise<EngineLine[]> => {
      const [a, b] = new Chess(fen).moves({ verbose: true }).map((m) => m.lan)
      const cp = 5 * Number(fen.split(' ')[4]) + depth
      return [
        { multipv: 1, depth, score: { cp }, pv: [a] },
        { multipv: 2, depth, score: { cp: cp - 1 }, pv: [b] },
      ]
    })
    return { engine: { flavor: 'lite-single', search }, depth: 16 }
  }
  const scores = (r: Awaited<ReturnType<typeof reviewGame>>) => r.positions.map((p) => [p.depth, p.lines[0].cp])

  for (const concurrency of [1, 4])
    it(`scores a position the same each time it comes up, ${concurrency} at once`, async () => {
      const got = scores(await reviewGame(game('*'), { ...drifting(), concurrency }))
      expect(got).toHaveLength(9)
      expect(got.slice(4, 8)).toEqual(got.slice(0, 4))
      expect(got[8]).toEqual(got[0])
    })

  it('asks no website for scores, which could turn it down', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await reviewGame(parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 *'), drifting())
    vi.unstubAllGlobals()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('scores the end of a game drawn by repetition as level', async () => {
    const got = scores(await reviewGame(game('1/2-1/2'), drifting()))
    expect(got[8]).toEqual([0, 0])
    expect(got[4]).toEqual(got[0])
    expect(got[0][1]).not.toBe(0)
    // Someone resigned or ran out of time there instead: no draw.
    saved.clear()
    expect(scores(await reviewGame(game('1-0'), drifting()))[8]).toEqual(got[0])
  })
})

describe('the second look behind the notes', () => {
  beforeEach(() => saved.clear())

  // 26.Nd4 leaves the knight to the rook, or so the first search says.
  const FENS = '[SetUp "1"]\n[FEN "3r2k1/1b3ppp/p7/8/8/5N2/PP3PPP/4R1K1 w - - 0 25"]\n[Result "*"]\n\n25. Nd4 h6 *'
  const engine = (deeper: string[]) => {
    const search = vi.fn(async ({ fen, depth }: { fen: string; depth: number }): Promise<EngineLine[]> => {
      const black = fen.split(' ')[1] === 'b'
      const after = fen.includes('3N4')
      const pv = !after ? ['h2h3', 'h7h6'] : !black ? ['d4f3'] : depth > 16 ? deeper : ['d8d4', 'h2h3', 'h7h6']
      return [{ multipv: 1, depth, score: { cp: after && black ? 500 : 20 }, pv }]
    })
    return { engine: { flavor: 'lite-single', search }, depth: 16 }
  }

  it('only changes the notes', async () => {
    for (const [deeper, coach] of [
      [['d8d4', 'g2g3', 'h7h6'], 'Nd4 hangs the knight on d4. Best was h3.'],
      [['h7h6', 'd4f3', 'g7g6'], /^(?!.*hangs)/],
    ] as const) {
      saved.clear()
      const game = parseGame(FENS)
      const got = await reviewGame(game, engine([...deeper]))
      expect(got.moves[0].coach).toMatch(coach)
      expect(got.positions.map((p) => p.depth)).toEqual([16, 16, 16])
      const plain = buildReview(game, got.positions)
      expect(got.summary).toEqual(plain.summary)
      expect(got.moves.map((m) => m.cls)).toEqual(plain.moves.map((m) => m.cls))
    }
  })
})
