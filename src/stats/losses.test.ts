import { describe, expect, it } from 'vitest'
import type { MoveClass } from '../analysis/types'
import type { GameRecord } from '../db/db'
import type { Phase } from '../lib/chess'
import type { DigestMove, ReviewDigest } from './digest'
import { decidingMove, lossOf, lostTimeClasses, whyLost } from './losses'

/** White's moves from a list of chances before each: every move takes you to the next one. */
const moves = (ep: number[], over: Record<number, Partial<DigestMove>> = {}): DigestMove[] =>
  ep.slice(0, -1).map((epBefore, i) => {
    const epAfter = ep[i + 1]
    const cls: MoveClass = epBefore - epAfter >= 0.1 ? 'mistake' : 'best'
    return { ply: 31 + i * 2, san: `m${i + 1}`, cls, phase: 'middlegame' as Phase, theme: null, epBefore, epAfter, accuracy: 50, ...over[i] }
  })

/** A PGN with a clock time after each ply, in seconds. */
const clocked = (times: Record<number, number>, plies = 40, fill = 300) =>
  Array.from({ length: plies }, (_, i) => `m {[%clk 0:${String(Math.floor((times[i + 1] ?? fill) / 60)).padStart(2, '0')}:${((times[i + 1] ?? fill) % 60).toFixed(1).padStart(4, '0')}]}`).join(' ')

const game = (over: Partial<GameRecord> = {}): GameRecord =>
  ({
    id: 'g', owner: 'lichess:me', platform: 'lichess', date: 1, userColor: 'white', userResult: 'loss', result: '0-1', termination: 'resignation',
    white: { name: 'me' }, black: { name: 'Bob' }, timeClass: 'rapid', timeControl: '600', rated: true, plies: 40, pgn: '', ...over,
  }) as GameRecord

const cause = (ep: number[], over: Record<number, Partial<DigestMove>> = {}, g: Partial<GameRecord> = {}) => lossOf(game(g), moves(ep, over), [])

describe('the move that decided a loss', () => {
  it('is the costliest one from the last time you were still in it', () => {
    // A blunder you came back from isn't what lost the game.
    expect(decidingMove(moves([0.9, 0.3, 0.6, 0.55, 0.3, 0.28, 0.02]))?.san).toBe('m6')
    expect(decidingMove(moves([0.5, 0.5, 0.1, 0.05, 0]))?.san).toBe('m2')
  })

  it("isn't one that made a lost position a little worse", () => {
    expect(decidingMove(moves([0.5, 0.2, 0.05, 0.02]))?.san).toBe('m1')
  })

  it("isn't one made when the game was already lost", () => {
    expect(decidingMove(moves([0.5, 0.45, 0.37, 0.3, 0.22, 0.02]))).toBeNull()
    // Not even when the score bounced back a little first.
    expect(decidingMove(moves([0.5, 0.35, 0.2, 0.28, 0.02]))?.san).toBe('m1')
  })

  it('is one the review faults, not the best move in a lost position', () => {
    expect(decidingMove(moves([0.5, 0.35, 0.3, 0], { 2: { cls: 'best' } }))?.san).toBe('m1')
    expect(decidingMove(moves([0.5, 0.45, 0.16, 0], { 1: { cls: 'excellent' }, 2: { cls: 'best' } }))).toBeNull()
  })

  it('is missing when the position went bad a little at a time', () => {
    expect(decidingMove(moves([0.5, 0.45, 0.38, 0.3, 0.22, 0.14, 0.06]))).toBeNull()
    expect(cause([0.5, 0.45, 0.38, 0.3, 0.22, 0.14, 0.06])).toMatchObject({ cause: 'misjudged', san: 'm2' })
  })
})

describe('the reason', () => {
  it('comes from the note, with its words', () => {
    for (const theme of ['hung', 'threat', 'chance'] as const) expect(cause([0.5, 0.1], { 0: { theme } })?.cause).toBe(theme)
    const told = [{ ply: 31, note: 'hangs the knight on f6' }]
    expect(lossOf(game(), moves([0.5, 0.1], { 0: { theme: 'hung' } }), told)).toEqual({ cause: 'hung', ply: 31, san: 'm1', what: 'hangs the knight on f6' })
  })

  it('falls back on the part of the game, and how it turned', () => {
    expect(cause([0.5, 0.1], { 0: { phase: 'opening' } })).toMatchObject({ cause: 'opening', what: 'took you from even to losing' })
    expect(cause([0.8, 0.5, 0.3], { 1: { phase: 'endgame' } })).toMatchObject({ cause: 'endgame', what: 'took you from even to worse' })
    expect(cause([0.5, 0.1])?.cause).toBe('misjudged')
  })

  it('is the clock when there was almost none left, whatever the move did', () => {
    const pgn = clocked({ 29: 20, 31: 12 })
    expect(cause([0.5, 0.1], { 0: { theme: 'hung' } }, { pgn })).toMatchObject({ cause: 'clock', what: 'played with 0:20 left' })
  })

  it('is rushing only with time to think, and only when the move took a moment', () => {
    const at = (before: number, after: number, over: Partial<GameRecord> = {}) => cause([0.5, 0.1], {}, { pgn: clocked({ 29: before, 31: after }), ...over })
    expect(at(400, 399)).toMatchObject({ cause: 'rushed', what: 'played in 1 second with 6:40 left' })
    expect(at(400, 396)?.cause).toBe('misjudged')
    expect(at(150, 149)?.cause).toBe('misjudged')
    // The increment is added after the move, so the clock can go up.
    expect(at(400, 408, { timeControl: '900+10' })).toMatchObject({ cause: 'rushed', what: 'played in 2 seconds with 6:40 left' })
    expect(at(50, 49.9, { timeControl: '60' })?.cause).toBe('misjudged')
    // Correspondence, or no clock times at all.
    expect(at(400, 399, { timeControl: '1/86400' })?.cause).toBe('misjudged')
    expect(cause([0.5, 0.1])?.cause).toBe('misjudged')
  })

  it('looks at how the game ended when the board had not lost it', () => {
    expect(cause([0.5, 0.5], {}, { termination: 'time' })).toMatchObject({ cause: 'clock', what: 'was your last move: time ran out in an even position' })
    expect(cause([0.8, 0.8])).toMatchObject({ cause: 'gaveUp', what: 'was your last move, in a winning position' })
    // Flagging in a lost position: the move that lost it is the reason.
    expect(cause([0.5, 0.1], { 0: { theme: 'hung' } }, { termination: 'time' })?.cause).toBe('hung')
  })

  it('needs a move to go on', () => expect(lossOf(game(), [], [])).toBeNull())
})

describe('your recent losses', () => {
  const digest = (g: GameRecord, ep: number[], theme = 'b'): [string, ReviewDigest] => {
    const own = moves(ep)
    return [
      g.id,
      {
        ply: Uint16Array.from(own, (m) => m.ply), san: own.map((m) => m.san).join(' '), cls: own.map(() => 'i').join(''), phase: own.map(() => 'b').join(''), theme: theme.repeat(own.length),
        epBefore: Float64Array.from(own, (m) => m.epBefore), epAfter: Float64Array.from(own, (m) => m.epAfter), moveAccuracy: Float64Array.from(own, () => 50), blackFirst: false, told: [],
      } as unknown as ReviewDigest,
    ]
  }
  const many = (n: number, over: (i: number) => Partial<GameRecord> = () => ({})) => Array.from({ length: n }, (_, i) => game({ id: `g${i}`, date: 1000 - i, ...over(i) }))

  it('puts the most common reason first, newest game first, and says what is not reviewed', () => {
    const games = many(25)
    const digests = new Map(games.slice(0, 12).map((g, i) => digest(g, i < 4 ? [0.9, 0.1] : [0.5, 0.1], i % 3 ? 'c' : 'b')))
    const w = whyLost(games, digests)!
    expect(w).toMatchObject({ timeClass: 'rapid', games: 20, wasWinning: 4 })
    expect(w.unreviewed).toEqual(games.slice(12, 20).map((g) => g.id))
    expect(w.causes.map((c) => [c.cause, c.losses.length])).toEqual([['threat', 8], ['hung', 4]])
    expect(w.causes[1].losses.map((l) => l.gameId)).toEqual(['g0', 'g3', 'g6', 'g9'])
    expect(w.causes[1].losses[0].opponent).toBe('Bob')
  })

  it('counts rated games only', () => {
    // The newest are casual, and a pasted game doesn't say.
    const games = [...many(4, (i) => ({ id: `c${i}`, date: 2000 + i, rated: false })), ...many(2, (i) => ({ id: `p${i}`, date: 3000 + i, rated: undefined })), ...many(6)]
    const w = whyLost(games, new Map(games.map((g) => digest(g, [0.5, 0.1]))))!
    expect(w.games).toBe(6)
    expect(w.causes.flatMap((c) => c.losses.map((l) => l.gameId))).toEqual(['g0', 'g1', 'g2', 'g3', 'g4', 'g5'])
    // Casual games don't pick the time control either.
    expect(lostTimeClasses([...many(9, () => ({ timeClass: 'blitz', rated: false })), ...many(2)])).toEqual(['rapid'])
    expect(whyLost(many(9, () => ({ rated: false })), new Map())).toBeNull()
  })

  it('keeps to losses in one time control: the one you play most lately, unless you pick', () => {
    const games = [...many(10, (i) => ({ timeClass: i < 7 ? 'blitz' : 'rapid' })), ...many(3, (i) => ({ id: `w${i}`, timeClass: 'bullet', userResult: 'win' }))]
    expect(lostTimeClasses(games)).toEqual(['blitz', 'rapid'])
    expect(whyLost(games, new Map())).toMatchObject({ timeClass: 'blitz', games: 7, causes: [] })
    expect(whyLost(games, new Map(), 'rapid')).toMatchObject({ timeClass: 'rapid', games: 3 })
    expect(whyLost(games, new Map(), 'bullet')?.timeClass).toBe('blitz')
    expect(whyLost(many(3, () => ({ userResult: 'win' })), new Map())).toBeNull()
  })
})
