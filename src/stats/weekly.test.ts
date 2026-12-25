import { describe, expect, it } from 'vitest'
import type { MoveReview } from '../analysis/types'
import type { AnalysisRecord, GameRecord } from '../db/db'
import { digestOf } from './digest'
import { weekStart, weeklyReport } from './weekly'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
let n = 0
function game(p: Partial<GameRecord> = {}): GameRecord {
  n++
  return {
    id: `g${n}`,
    platform: 'chesscom',
    owner: 'chesscom:me',
    white: { name: 'me', rating: 1500 },
    black: { name: 'them', rating: 1500 },
    result: '1-0',
    userColor: 'white',
    userResult: 'win',
    timeClass: 'blitz',
    date: new Date(2026, 11, 1, 12).getTime() + n * 60_000,
    pgn: '1. e4 e5 *',
    plies: 60,
    ...p,
  }
}
function move(p: Partial<MoveReview>): MoveReview {
  return { ply: 1, san: 'e4', uci: 'e2e4', color: 'w', fenBefore: START, fenAfter: START, cls: 'best', epBefore: 0.5, epAfter: 0.5, accuracy: 100, coach: '', ...p }
}
function analysis(g: GameRecord, moves: MoveReview[], acc = 80): AnalysisRecord {
  return {
    gameId: g.id,
    engine: 'test',
    depth: 12,
    createdAt: 0,
    positions: [],
    moves,
    summary: { accuracy: { white: acc, black: acc }, counts: { white: {}, black: {} }, keyMoments: [] },
  }
}
describe('weeklyReport', () => {
  it('starts weeks on Monday', () => {
    const wed = new Date(2026, 11, 16, 15).getTime()
    expect(new Date(weekStart(wed)).getDay()).toBe(1)
    expect(new Date(weekStart(wed)).getDate()).toBe(14)
  })

  it('summarises the week against the one before', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    const thisWeek = (h: number) => new Date(2026, 11, 14, h).getTime()
    const g1 = game({ date: thisWeek(10), white: { name: 'me', rating: 1520 } })
    const g2 = game({ date: thisWeek(11), white: { name: 'me', rating: 1528 }, userResult: 'loss', result: '0-1' })
    const old = game({ date: new Date(2026, 11, 9).getTime(), white: { name: 'me', rating: 1500 } })
    const analyses = new Map([
      [g1.id, digestOf(analysis(g1, [move({ ply: 31, cls: 'great', san: 'Nxe5' }), move({ ply: 41, cls: 'blunder', fenBefore: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1' })], 84))],
      [g2.id, digestOf(analysis(g2, [move({ ply: 21, cls: 'brilliant', san: 'Qxh7+' })], 76))],
    ])
    const r = weeklyReport({ now, games: [g1, g2, old], analyses })
    expect(r.games).toBe(2)
    expect(r.wdl).toEqual({ win: 1, draw: 0, loss: 1 })
    expect(r.accuracy).toBe(80)
    expect(r.prev.games).toBe(1)
    expect(r.rating).toEqual({ owner: 'chesscom:me', timeClass: 'blitz', from: 1500, to: 1528 })
    expect(r.bestMove).toMatchObject({ san: 'Qxh7+', cls: 'brilliant', gameId: g2.id, uci: 'e2e4', fenBefore: START })
    expect(r.mistakesByPhase).toEqual({ phase: 'endgame', count: 1 })
  })

  it('compares one account with itself when the week switches site', () => {
    const now = new Date(2026, 11, 16, 12).getTime()
    const on = (day: number, owner: string, rating: number) => game({ owner, date: new Date(2026, 11, day, 10).getTime(), white: { name: 'me', rating } })
    const games = [on(8, 'chesscom:me', 1100), on(11, 'lichess:me', 1720), on(14, 'chesscom:me', 1110), on(15, 'chesscom:me', 1123), on(16, 'lichess:me', 1700)]
    expect(weeklyReport({ now, games, analyses: new Map() }).rating).toEqual({ owner: 'chesscom:me', timeClass: 'blitz', from: 1100, to: 1123 })
  })
})
