import { beforeAll, describe, expect, it } from 'vitest'
import type { GameRecord, OpeningEvalRecord } from '../db/db'
import { loadBook } from '../openings/book'
import { SLIP_DEPTH, moveLabel, numbered, openingSlips } from './openingSlips'

let n = 0
function game(moves: string, p: Partial<GameRecord> = {}): GameRecord {
  n++
  return {
    id: `t:${n}`,
    platform: 'lichess',
    owner: 'lichess:me',
    white: { name: 'them' },
    black: { name: 'me' },
    result: '1-0',
    userColor: 'black',
    userResult: 'loss',
    timeClass: 'blitz',
    date: n,
    opening: 'Italian Game: Two Knights Defense',
    pgn: `${moves} 1-0`,
    plies: 20,
    ...p,
  }
}
const times = (k: number, moves: string, p: Partial<GameRecord> = {}) => Array.from({ length: k }, () => game(moves, p))
const table = (rows: [line: string, win: number, best?: string, depth?: number][]) =>
  new Map<string, OpeningEvalRecord>(rows.map(([line, win, best, depth = SLIP_DEPTH]) => [line, { line, win, best, depth }]))

// Black's 3… a5 in the Italian loses ground.
const BEFORE = 'e4 e5 Nf3 Nc6 Bc4'
const ITALIAN = '1. e4 e5 2. Nf3 Nc6 3. Bc4'
const EVALS = table([
  ['e4', 53, 'e7e5'],
  ['e4 e5', 53, 'g1f3'],
  ['e4 e5 Nf3', 53, 'b8c6'],
  ['e4 e5 Nf3 Nc6', 53, 'f1c4'],
  [BEFORE, 53, 'g8f6'],
  [`${BEFORE} a5`, 65, 'd2d4'],
])

describe('repeated opening slips', () => {
  beforeAll(loadBook)

  it('finds a move you keep playing that loses ground', () => {
    const games = [...times(4, `${ITALIAN} a5`), ...times(2, `${ITALIAN} Nf6`)]
    const { slips } = openingSlips(games, EVALS)
    expect(slips).toHaveLength(1)
    expect(slips[0]).toMatchObject({ san: 'a5', times: 4, reached: 6, bestSan: 'Nf6', color: 'black', opening: 'Italian Game', ply: 6, gameId: games[3].id })
    expect(slips[0].loss).toBeCloseTo(0.12)
    expect(slips[0].pawns).toBeGreaterThan(1)
  })

  it('needs the same move three times', () => {
    expect(openingSlips(times(2, `${ITALIAN} a5`), EVALS)).toEqual({ slips: [], missing: [] })
  })

  it('asks for the positions it has no deep evaluation of', () => {
    const shallow = table([
      [BEFORE, 53, 'g8f6', 12],
      [`${BEFORE} a5`, 65, 'd2d4', 12],
    ])
    const r = openingSlips(times(3, `${ITALIAN} a5`), shallow)
    expect(r.slips).toEqual([])
    expect(r.missing).toContain(BEFORE)
    expect(r.missing).toContain(`${BEFORE} a5`)
  })

  it("drops a slip you've stopped playing", () => {
    expect(openingSlips([...times(5, `${ITALIAN} a5`), ...times(3, `${ITALIAN} Nf6`)], EVALS).slips).toEqual([])
  })

  it('counts different move orders to the same position together', () => {
    const other = '1. e4 Nc6 2. Nf3 e5 3. Bc4'
    const evals = table([...[...EVALS.values()].map((e) => [e.line, e.win, e.best] as [string, number, string]), ['e4 Nc6 Nf3', 53, 'e7e5'], ['e4 Nc6', 53, 'g1f3']])
    const { slips } = openingSlips([...times(3, `${ITALIAN} a5`), ...times(3, `${other} a5`)], evals)
    expect(slips.map((s) => [s.san, s.times])).toEqual([['a5', 6]])
  })

  it('lets a named gambit cost a little more', () => {
    // The King's Gambit costs about 7 points of winning chances, and people play it on purpose.
    const white = { userColor: 'white' as const, opening: "King's Gambit" }
    const evals = (after: number) => table([['e4 e5', 53, 'g1f3'], ['e4 e5 f4', after, 'e5f4']])
    expect(openingSlips(times(5, '1. e4 e5 2. f4', white), evals(46)).slips).toEqual([])
    expect(openingSlips(times(5, '1. e4 e5 2. f4', white), evals(40)).slips).toHaveLength(1)
  })

  it('writes moves with their numbers', () => {
    expect(numbered(['e4', 'c6', 'd4'])).toBe('1. e4 c6 2. d4')
    expect([moveLabel(7, 'Nf3'), moveLabel(8, 'Nf6')]).toEqual(['4. Nf3', '4… Nf6'])
  })
})
