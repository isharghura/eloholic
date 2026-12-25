import { describe, expect, it } from 'vitest'
import type { WeekReport } from '../stats/weekly'
import { cardStats, weekRange } from './weekCard'

const week = (over: Partial<WeekReport> = {}): WeekReport => ({
  start: new Date(2026, 11, 14).getTime(),
  end: new Date(2026, 11, 21).getTime(),
  games: 7,
  wdl: { win: 4, draw: 1, loss: 2 },
  score: 64.3,
  accuracy: 74.2,
  reviewed: 7,
  prev: { games: 4, score: 0, accuracy: 70 },
  rating: { owner: 'chesscom:me', timeClass: 'blitz', from: 1420, to: 1450 },
  bestMove: null,
  mistakesByPhase: null,
  puzzlesSolved: 0,
  ...over,
})

describe('week card', () => {
  it('leads with games, accuracy and rating, with signed changes', () => {
    const s = cardStats(week())
    expect(s.map((x) => x.label)).toEqual(['Games played', 'Accuracy', 'Blitz rating', 'Score'])
    expect(s[1]).toMatchObject({ value: '74%', sub: { text: '+4 vs last week', tone: 'up' } })
    expect(s[2]).toMatchObject({ value: '1450', sub: { text: '+30 this week', tone: 'up' } })
  })
  it('skips what the week lacks and shows at most four', () => {
    const s = cardStats(week({ accuracy: null, rating: null, puzzlesSolved: 9, mistakesByPhase: { phase: 'endgame', count: 3 } }))
    expect(s.map((x) => x.label)).toEqual(['Games played', 'Puzzles solved', 'Most mistakes in the', 'Score'])
    expect(cardStats(week({ puzzlesSolved: 2, mistakesByPhase: { phase: 'opening', count: 1 } }))).toHaveLength(4)
  })
  it('shows a rating drop with a minus sign', () => {
    expect(cardStats(week({ rating: { owner: 'chesscom:me', timeClass: 'rapid', from: 1500, to: 1488 } }))[2].sub).toEqual({ text: '−12 this week', tone: 'down' })
  })
  it('writes the week as a date range', () => {
    expect(weekRange(week())).toMatch(/14 – 20, 2026$/)
    const r = week({ start: new Date(2026, 11, 28).getTime(), end: new Date(2027, 0, 4).getTime() })
    expect(weekRange(r)).toMatch(/2027$/)
    expect(weekRange(r)).toMatch(/Jan/)
  })
})
