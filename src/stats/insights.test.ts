import { describe, expect, it } from 'vitest'
import type { GameRecord } from '../db/db'
import { mistakeProfile, overview } from './compute'
import { insights } from './insights'
import { archetypeOf, playstyle } from './playstyle'

let n = 0
function game(p: Partial<GameRecord>): GameRecord {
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
    date: Date.UTC(2026, 0, 1 + (n % 28), 12),
    pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
    plies: 4,
    ...p,
  }
}

const many = (k: number, p: Partial<GameRecord>) => Array.from({ length: k }, () => game(p))

describe('insights', () => {
  it('spots a gap between White and Black', () => {
    const games = [
      ...many(10, { userColor: 'white', userResult: 'win' }),
      ...many(10, { userColor: 'black', userResult: 'loss', black: { name: 'me', rating: 1500 }, white: { name: 'them', rating: 1500 } }),
    ]
    const out = insights(overview(games), mistakeProfile(games, new Map()), games)
    const color = out.find((i) => i.id === 'color')
    expect(color?.text).toBe('You score 100% as White but 0% as Black.')
  })

  it('flags losing on time', () => {
    const games = [...many(8, { userResult: 'loss', termination: 'time' }), ...many(4, { userResult: 'loss', termination: 'resignation' })]
    const out = insights(overview(games), mistakeProfile(games, new Map()), games)
    expect(out.find((i) => i.id === 'timeout')?.tone).toBe('bad')
  })

  it('says nothing without enough games', () => {
    const games = many(3, { userResult: 'loss', termination: 'time' })
    expect(insights(overview(games), mistakeProfile(games, new Map()), games)).toEqual([])
  })
})

describe('playstyle', () => {
  it('needs at least 10 games', () => {
    expect(playstyle(many(5, {}), new Map())).toBeNull()
  })

  it('rates a capture-and-check-heavy player as more aggressive than a quiet one', () => {
    const sharp = playstyle(many(10, { pgn: '1. e4 d5 2. exd5 Qxd5 3. Qh5 Qxh5 4. Bb5+ c6 5. Bxc6+ Nxc6 1-0' }), new Map())!
    const quiet = playstyle(many(10, { pgn: '1. d3 d6 2. Nd2 Nd7 3. Ngf3 Ngf6 4. g3 g6 5. Bg2 Bg7 6. O-O O-O 1/2-1/2' }), new Map())!
    expect(sharp.traits.aggression).toBeGreaterThan(quiet.traits.aggression)
    expect(quiet.traits.solidity).toBeGreaterThan(sharp.traits.solidity)
  })

  it('picks archetypes from traits', () => {
    expect(archetypeOf({ aggression: 80, tactics: 60, solidity: 30, speed: 50, endgame: 50 })).toBe('riskTaker')
    expect(archetypeOf({ aggression: 70, tactics: 60, solidity: 60, speed: 50, endgame: 50 })).toBe('carefulAttacker')
    expect(archetypeOf({ aggression: 30, tactics: 40, solidity: 70, speed: 50, endgame: 50 })).toBe('positional')
    expect(archetypeOf({ aggression: 40, tactics: 50, solidity: 50, speed: 50, endgame: 80 })).toBe('endgame')
  })
})
