import { describe, expect, it } from 'vitest'
import type { PuzzleRecord } from '../db/db'
import { NOT_DUE, pastPuzzles, pickRun, RUN_SIZE, schedule } from './run'

const now = 1_000_000_000_000
const day = 86400_000
const p = (id: string, x: Partial<PuzzleRecord> = {}) =>
  ({ id, source: 'mine', kind: 'tactic', due: now - 1, streak: 0, createdAt: 0, fen: '', solution: [], accept: [], ...x }) as unknown as PuzzleRecord
const ids = (ps: PuzzleRecord[]) => ps.map((x) => x.id)

describe('training runs', () => {
  it('plays due reviews first, then tactics, then drills, newest first', () => {
    const all = [p('drill', { kind: 'drill' }), p('old', { createdAt: 1 }), p('new', { createdAt: 2 }), p('due', { kind: 'drill', lastAttempt: now - day })]
    expect(ids(pickRun(all, 'auto', now))).toEqual(['due', 'new', 'old', 'drill'])
  })
  it('leaves out puzzles that are not due, and other kinds', () => {
    const all = [p('later', { due: now + day }), p('drill', { kind: 'drill' }), p('tactic')]
    expect(ids(pickRun(all, 'tactic', now))).toEqual(['tactic'])
    expect(ids(pickRun(all, 'due', now))).toEqual([])
  })
  it('stops at one run', () => {
    expect(pickRun(Array.from({ length: 40 }, (_, i) => p(`${i}`)), 'auto', now)).toHaveLength(RUN_SIZE)
  })
  it('brings a miss back tomorrow and spaces out solves', () => {
    expect(schedule(p('a', { streak: 3 }), false, now)).toEqual({ due: now + day, streak: 0, lastAttempt: now })
    expect(schedule(p('a'), true, now).due).toBe(now + 3 * day)
    expect(schedule(p('a', { streak: 1 }), true, now).due).toBe(now + 7 * day)
  })
})

describe('past puzzles', () => {
  const at = (puzzleId: string, time: number, success: boolean) => ({ puzzleId, at: time, success })

  it('lists each puzzle once, by its latest try, latest first', () => {
    const past = pastPuzzles([p('a'), p('b'), p('never tried')], [at('a', 3, true), at('a', 1, false), at('b', 2, false)])
    expect(past.map((x) => [x.puzzle.id, x.solved, x.at])).toEqual([['a', true, 3], ['b', false, 2]])
  })
  it('skips tries at puzzles that are gone', () => {
    expect(pastPuzzles([], [at('gone', 1, true)])).toEqual([])
  })
  it('never asks again for one kept only to look back on', () => {
    expect(pickRun([p('kept', { source: 'opening', kind: 'lichess', lastAttempt: now, due: NOT_DUE })], 'auto', now)).toEqual([])
  })
})
