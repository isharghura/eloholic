import { describe, expect, it } from 'vitest'
import { moveScores, phaseAccuracy } from '../analysis/accuracy'
import { buildReview, parseGame } from '../analysis/reviewGame'
import { sacrificeValue } from '../analysis/sacrifice'
import { winPercent } from '../analysis/winChance'
import type { AnalysisRecord, GameRecord } from '../db/db'
import type { PositionEval } from '../engine/types'
import { remember } from '../lib/remember'
import { phaseOf } from '../lib/chess'
import { mistakeProfile } from './compute'
import { digestOf, movesFrom, movesOf, noteGist } from './digest'
import { errorTheme } from './errorTheme'

const PGN = '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 Bc5 5. Bxf7+ Ke7 6. Bd5 Qe8 7. d3 Nxd5 8. exd5 Nd4 9. c3 Nf5 10. O-O h6 1-0'
const SWINGS = [20, 30, 25, 40, 30, 35, 30, 60, 20, 120, 110, 180, 30, 40, 35, 60, -40, 20, 25, 160, 90]

function review(pgn: string): AnalysisRecord {
  const parsed = parseGame(pgn)
  const positions = parsed.fens.map((_, i): PositionEval => ({ depth: 12, source: 'engine', lines: [{ move: 'a2a3', pv: ['a2a3'], cp: SWINGS[i % SWINGS.length] }] }) as PositionEval)
  return { gameId: 'g', engine: 'test', depth: 12, createdAt: 1, positions, ...buildReview(parsed, positions) }
}

describe('review digests', () => {
  for (const [name, pgn] of [
    ['a normal game', PGN],
    ['a game Black starts', '[SetUp "1"]\n[FEN "4k3/4p3/8/8/8/8/4P3/4K3 b - - 0 1"]\n\n1... e5 2. e4 Kd7 3. Kd2 Kd6 *'],
  ])
    it(`keep what the stats read, for ${name}`, () => {
      const a = review(pgn)
      const d = digestOf(a)
      const scores = moveScores(a.positions, a.moves)
      for (const color of ['white', 'black'] as const) {
        const own = a.moves.filter((m) => m.color === color[0])
        expect(own.length).toBeGreaterThan(1)
        expect(movesOf(d, color)).toEqual(
          own.map((m) => ({
            ply: m.ply,
            san: m.san,
            cls: m.cls,
            phase: phaseOf(m.ply, m.fenBefore),
            theme: errorTheme(m),
            epBefore: m.epBefore,
            epAfter: m.epAfter,
            accuracy: m.accuracy,
            score: scores[a.moves.indexOf(m)] ?? undefined,
          })),
        )
        // The review page reads the same things without a digest.
        const direct = movesFrom(a.moves, color[0] as 'w' | 'b')
        expect(direct.moves).toMatchObject(movesOf(d, color).map(({ score: _, ...m }) => m))
        expect(direct.told).toEqual(d.told.filter((t) => own.some((m) => m.ply === t.ply)))
      }
      expect(d.accuracy).toEqual(a.summary.accuracy)
      expect([...d.opening]).toEqual(a.positions.slice(0, 25).map((p) => winPercent(p.lines[0])))
      expect(d.sacrifices).toEqual(
        a.moves.filter((m) => !m.san.includes('x') && m.epBefore - m.epAfter < 0.05 && sacrificeValue(m.fenBefore, m.fenAfter) >= 2).map((m) => m.ply),
      )
    })
})

describe('accuracy by phase in the stats', () => {
  const a = review(PGN)
  const game = { id: 'g', userColor: 'white', pgn: PGN, date: 1 } as GameRecord
  it("is the review's, and the game's accuracy when it has one phase", () => {
    const { phaseAccuracy: stats } = mistakeProfile([game], new Map([['g', digestOf(a)]]))
    expect(stats).toEqual(phaseAccuracy(a.positions, a.moves, 'w'))
    expect(stats.opening).toBeCloseTo(a.summary.accuracy.white!, 5)
  })
  it('leaves out a digest from before moves had scores', () => {
    const { moveScore: _, ...old } = digestOf(a)
    expect(mistakeProfile([game], new Map([['g', old]])).phaseAccuracy).toEqual({ opening: null, middlegame: null, endgame: null })
  })
})

describe('the gist of a note', () => {
  it('is its first sentence, without the move', () => {
    expect(noteGist({ san: 'Nd4', coach: 'Nd4 hangs the knight on d4. Best was h3.' })).toBe('hangs the knight on d4')
    expect(noteGist({ san: 'h3', coach: 'h3 misses a chance to win a rook with Bxd4.' })).toBe('misses a chance to win a rook with Bxd4')
    expect(noteGist({ san: 'h3', coach: 'White goes from better to about equal. Best was O-O.' })).toBe('White goes from better to about equal')
  })
})

describe('remember', () => {
  it('answers again without working it out, until the arguments change', () => {
    let runs = 0
    const f = remember((xs: number[], k: number) => (runs++, xs.map((x) => x * k)), 2)
    const xs = [1, 2]
    expect(f(xs, 2)).toBe(f(xs, 2))
    expect(runs).toBe(1)
    expect(f([1, 2], 2)).toEqual([2, 4])
    f(xs, 3)
    expect(runs).toBe(3)
    f(xs, 2) // pushed out by the two after it
    expect(runs).toBe(4)
  })
})
