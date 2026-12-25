import { describe, expect, it } from 'vitest'
import type { PuzzleRecord } from '../db/db'
import { dayKey, pickMine, puzzleStreak, type DailyLog } from './daily'

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 15).getTime()
const p = (id: string, over: Partial<PuzzleRecord> = {}) => ({ id, source: 'mine', kind: 'tactic', fen: '', solution: [], due: 0, streak: 0, createdAt: 0, ...over }) as PuzzleRecord

describe('daily puzzle', () => {
  it('names days by the local calendar', () => {
    expect(dayKey(at(2026, 12, 9))).toBe('2026-12-09')
  })

  it('counts a streak of days done, solved or not', () => {
    const log: DailyLog = { '2026-12-17': { id: 'a', done: true, solved: false }, '2026-12-18': { id: 'b', done: true, solved: true } }
    // Today not done yet: the streak still stands.
    expect(puzzleStreak(log, [], at(2026, 12, 19))).toBe(2)
    expect(puzzleStreak({ ...log, '2026-12-19': { id: 'c', done: true } }, [], at(2026, 12, 19))).toBe(3)
    // A missed day ends it.
    expect(puzzleStreak(log, [], at(2026, 12, 20))).toBe(0)
    // Any other puzzle keeps it going.
    expect(puzzleStreak(log, [{ at: at(2026, 12, 19) }, { at: at(2026, 12, 20) }], at(2026, 12, 20))).toBe(4)
    // Picked but not done doesn't count.
    expect(puzzleStreak({ '2026-12-19': { id: 'c' } }, [], at(2026, 12, 19))).toBe(0)
  })

  it('picks the same tactic all day, preferring ones not tried this week', () => {
    const now = at(2026, 12, 19)
    const pool = [p('a', { lastAttempt: now - 86400_000 }), p('b'), p('c'), p('d', { kind: 'drill' })]
    const pick = pickMine(pool, '2026-12-19', now)
    expect(['b', 'c']).toContain(pick?.id)
    expect(pickMine([...pool].reverse(), '2026-12-19', now)?.id).toBe(pick?.id)
    expect(pickMine([p('x', { kind: 'drill' })], '2026-12-19', now)).toBeNull()
  })
})
