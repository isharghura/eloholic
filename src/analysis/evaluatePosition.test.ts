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
const { evaluatePosition } = await import('./reviewGame')

const FEN = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3'
const line = (multipv: number, depth: number, cp: number): EngineLine => ({ multipv, depth, score: { cp }, pv: ['g8f6'] })
const settings = (answers: EngineLine[][]) => {
  const search = vi.fn(async () => answers.shift() ?? [])
  return { engine: { flavor: 'lite-single', search }, depth: 16, useCloud: false, useTablebase: false }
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
