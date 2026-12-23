import { describe, expect, it } from 'vitest'
import type { AnalysisRecord, GameRecord, OpeningEvalRecord } from '../db/db'
import { digestOf } from './digest'
import { CHECK_PLY, MIN_GAMES, expectedScore, openingMoves, openingReport, pawnsText, type OpeningReportRow } from './openingReport'

const RUY = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8'
const LINE = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8'
  .replace(/\d+\. /g, '')

let n = 0
function game(p: Partial<GameRecord> = {}): GameRecord {
  n++
  return {
    id: `t:${n}`,
    platform: 'lichess',
    owner: 'lichess:me',
    white: { name: 'me', rating: 1500 },
    black: { name: 'them', rating: 1500 },
    result: '1-0',
    userColor: 'white',
    userResult: 'win',
    timeClass: 'blitz',
    date: n,
    opening: 'Ruy Lopez: Closed',
    pgn: `${RUY} 1-0`,
    plies: 26,
    ...p,
  }
}
/** `wins` wins and the rest losses. */
const run = (count: number, wins: number, p: Partial<GameRecord> = {}) =>
  Array.from({ length: count }, (_, i) => game({ userResult: i < wins ? 'win' : 'loss', ...p }))
const evals = (win: number) => new Map<string, OpeningEvalRecord>([[LINE, { line: LINE, win }]])
const only = (games: GameRecord[], win?: number): OpeningReportRow =>
  openingReport(games, new Map(), win === undefined ? new Map() : evals(win)).slots.flatMap((s) => s.rows)[0]

describe('opening report', () => {
  it('looks at the position after move 12', () => {
    expect(openingMoves(game())).toHaveLength(CHECK_PLY)
    expect(openingMoves(game()).join(' ')).toBe(LINE)
  })

  it('groups games by the choice you made', () => {
    const black = { userColor: 'black' as const, opening: 'X' }
    const r = openingReport(
      [
        game(),
        game({ ...black, pgn: '1. e4 c5 1-0' }),
        game({ ...black, pgn: '1. d4 {[%clk 0:03:00]} d5 1-0' }),
        game({ ...black, pgn: '1. c4 e5 1-0' }),
        game({ ...black, pgn: '[SetUp "1"]\n\n1. e4 c5 1-0' }),
      ],
      new Map(),
      new Map(),
    )
    expect(r.slots.map((s) => [s.id, s.games])).toEqual([
      ['white', 1],
      ['e4', 1],
      ['d4', 1],
      ['other', 1],
    ])
  })

  it('predicts the score from ratings and colour', () => {
    expect(expectedScore(game())).toBeCloseTo(0.53)
    expect(expectedScore(game({ userColor: 'black' }))).toBeCloseTo(0.47)
    expect(expectedScore(game({ black: { name: 'them', rating: 1900 } }))).toBeCloseTo(0.121, 2)
    expect(expectedScore(game({ black: { name: 'them' } }))).toBeCloseTo(0.53)
  })

  it('gives no verdict on a few games, and asks for no engine work', () => {
    const r = openingReport(run(MIN_GAMES - 1, 0), new Map(), new Map())
    expect(r.slots[0].rows[0].verdict).toBe('few')
    expect(r.missing).toEqual([])
  })

  it('needs the engine before a verdict, and lists each line once', () => {
    const r = openingReport(run(20, 2), new Map(), new Map())
    expect(r.slots[0].rows[0].verdict).toBe('unchecked')
    expect(r.missing).toEqual([LINE])
  })

  it('says fix when you come out of it worse', () => {
    const row = only(run(20, 8), 38)
    expect(row.verdict).toBe('fix')
    expect(row.reason).toContain('20 of 20 games')
    expect(row.standing!.pawns).toBeCloseTo(-1.33, 1)
  })

  it('keeps an opening that leaves you worse but scores', () => {
    expect(only(run(20, 15), 38).verdict).toBe('keep')
  })

  it("doesn't blame the opening for games lost later", () => {
    expect(only(run(20, 5), 53).verdict).toBe('later')
  })

  it("never says the points go later when you're clearly behind and losing", () => {
    // Uneven positions: the average alone isn't conclusive, but the results agree with it.
    const other = LINE.replace(/Re8$/, 'g6')
    const games = [...run(10, 2), ...run(10, 3, { pgn: `${other} 0-1` })]
    const e = new Map([...evals(10), [other, { line: other, win: 82 }] as const])
    expect(openingReport(games, new Map(), e).slots[0].rows[0].verdict).toBe('fix')
  })

  it('calls slightly low results luck, not normal', () => {
    const row = only(run(20, 9), 53)
    expect(row.verdict).toBe('keep')
    expect(row.reason).toContain('can be luck over 20 games')
  })

  it("doesn't blame the opening for strong opponents", () => {
    // 25% against players 200 points stronger is what the ratings predict.
    expect(only(run(20, 5, { black: { name: 'them', rating: 1700 } }), 53).verdict).toBe('keep')
  })

  it("reads the position from a game's own review", () => {
    const games = run(10, 5, { userColor: 'black' })
    // White is a pawn and a half up after move 12.
    const positions = Array.from({ length: 27 }, (_, i) => ({ depth: 12, source: 'engine', lines: [{ move: '', pv: [], cp: i === CHECK_PLY ? 150 : 0 }] }))
    const analyses = new Map(games.map((g) => [g.id, digestOf({ gameId: g.id, positions, moves: [], summary: {} } as unknown as AnalysisRecord)]))
    const r = openingReport(games, analyses, new Map())
    expect(r.missing).toEqual([])
    const row = r.slots.find((s) => s.id === 'e4')!.rows[0]
    expect(row.standing!.pawns).toBeCloseTo(-1.5)
    expect(row.verdict).toBe('fix')
  })

  it('puts openings to fix first', () => {
    const r = openingReport([...run(30, 15, { opening: 'Fine', pgn: '1. d4 d5 1-0' }), ...run(10, 3)], new Map(), evals(35))
    expect(r.slots[0].rows.map((x) => x.name)).toEqual(['Ruy Lopez', 'Fine'])
  })

  it('writes pawns in words', () => {
    expect([pawnsText(0.04), pawnsText(-1), pawnsText(0.62)]).toEqual(['level', '1.0 pawn behind', '0.6 pawns ahead'])
  })
})
