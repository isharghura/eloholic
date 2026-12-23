import { describe, expect, it } from 'vitest'
import type { AnalysisRecord, GameRecord } from '../db/db'
import type { MoveClass, MoveReview } from '../analysis/types'
import { coachText } from '../analysis/coach'
import { digestOf } from './digest'
import { errorTheme } from './errorTheme'
import { workOn } from './workOn'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const MID = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/3P4/2NBPN2/PP3PPP/R2QK2R w KQ - 0 9'

function move(ply: number, cls: MoveClass, coach = '', ep: [number, number] = [0.5, 0.5]): MoveReview {
  return { ply, san: `m${ply}`, uci: 'e2e4', color: ply % 2 ? 'w' : 'b', fenBefore: ply > 24 ? MID : START, fenAfter: MID, cls, epBefore: ep[0], epAfter: ep[1], accuracy: 50, coach }
}

function game(i: number, moves: MoveReview[], over: Partial<GameRecord> = {}): [GameRecord, AnalysisRecord] {
  const id = `g${i}`
  const g = { id, date: 1_000_000 - i, userColor: 'white', userResult: 'loss', pgn: '1. e4', platform: 'chesscom', owner: 'chesscom:me', ...over } as GameRecord
  const filler = Array.from({ length: 40 }, (_, k) => move(k * 2 + 1, 'best'))
  const a = { gameId: id, positions: [], summary: {}, moves: [...moves, ...filler.filter((f) => !moves.some((m) => m.ply === f.ply))] } as unknown as AnalysisRecord
  return [g, a]
}

function run(pairs: [GameRecord, AnalysisRecord][]) {
  return workOn(
    pairs.map((p) => p[0]),
    new Map(pairs.map((p) => [p[0].id, digestOf(p[1])])),
  )
}

describe('error themes', () => {
  it('reads the reason out of the coach note', () => {
    const base = { color: 'w' as const, fenBefore: START, fenAfter: START, san: 'Qh5' }
    expect(errorTheme({ cls: 'blunder', coach: coachText({ ...base, cls: 'blunder', mateAfter: -2 }) })).toBe('mateThreats')
    expect(coachText({ ...base, cls: 'good', mateBefore: 2, mateAfter: 3 })).toContain('is good, but there was mate in 2.')
    expect(errorTheme({ cls: 'mistake', coach: coachText({ ...base, cls: 'mistake', mateBefore: 3 }) })).toBe('missedMate')
    expect(errorTheme({ cls: 'miss', coach: coachText({ ...base, cls: 'miss' }) })).toBe('tactics')
    expect(errorTheme({ cls: 'blunder', coach: 'Nf6 hangs your knight on f6. Best was Be2.' })).toBe('hanging')
    expect(errorTheme({ cls: 'mistake', coach: 'Bd3 misses a fork with Nc7.' })).toBe('tactics')
    expect(errorTheme({ cls: 'mistake', coach: 'a3 is a mistake. Best was O-O.' })).toBeNull()
  })
})

describe('things to work on', () => {
  it('needs a few reviewed games first', () => {
    expect(run([game(1, [])]).items).toEqual([])
  })

  it('ranks by how many games a habit turns up in, with the newest example', () => {
    const pairs = Array.from({ length: 10 }, (_, i) =>
      game(i, [
        ...(i < 6 ? [move(31, 'blunder', 'Nf6 hangs your knight on f6.'), move(41, 'blunder', 'Bb5 hangs your bishop on b5.')] : []),
        ...(i < 3 ? [move(33, 'mistake', 'Bd3 misses a fork with Nc7.')] : []),
        ...(i === 0 ? [move(35, 'blunder', 'Qd2 allows mate in 2.')] : []),
      ]),
    )
    const r = run(pairs)
    expect(r.games).toBe(10)
    expect(r.items.map((x) => x.theme)).toEqual(['hanging', 'tactics'])
    expect(r.items[0]).toMatchObject({ count: 6, evidence: 'You left material en prise in 6 of your last 10 games.', example: { gameId: 'g0', ply: 31 } })
    expect(r.items[1].practice?.to).toBe('/puzzles?train=tactic')
  })

  it('finds won games thrown away', () => {
    const pairs = Array.from({ length: 6 }, (_, i) =>
      game(i, i < 3 ? [move(39, 'best', '', [0.9, 0.9]), move(41, 'blunder', 'h3 is a blunder.', [0.9, 0.3])] : [], { userResult: i < 3 ? 'draw' : 'win' }),
    )
    expect(run(pairs).items[0]).toMatchObject({ theme: 'converting', count: 3 })
  })

  it('counts time trouble from the clock comments', () => {
    const pgn = (secs: number) => Array.from({ length: 30 }, (_, k) => `{[%clk 0:00:${String(k === 20 ? secs : 50).padStart(2, '0')}]}`).join(' ')
    const pairs = Array.from({ length: 6 }, (_, i) => game(i, [move(21, 'mistake', 'g4 is a mistake.')], { pgn: pgn(i < 4 ? 5 : 50), timeControl: '180' }))
    expect(run(pairs).items.find((x) => x.theme === 'timeTrouble')?.count).toBe(4)
  })
})
