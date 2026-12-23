import { Chess } from 'chess.js'
import { describe, expect, it } from 'vitest'
import { parseGame } from '../analysis/reviewGame'
import { parseClocks } from '../import/pgn'
import { botGameRecord, botRatingFor, clockOf, outcomeOf, pickMove, playFromHere, readFromHere, thinkTime } from './bot'

const moves = [
  { uci: 'e2e4', san: 'e4', p: 0.6 },
  { uci: 'd2d4', san: 'd4', p: 0.3 },
  { uci: 'g1f3', san: 'Nf3', p: 0.09 },
  { uci: 'g2g4', san: 'g4', p: 0.01 },
]

describe('pickMove', () => {
  it('samples in proportion to how often humans play each move', () => {
    expect(pickMove(moves, () => 0)?.san).toBe('e4')
    expect(pickMove(moves, () => 0.65)?.san).toBe('d4')
    expect(pickMove(moves, () => 0.95)?.san).toBe('Nf3')
  })
  it('never plays a move under 2% unless it is the only one', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) seen.add(pickMove(moves, () => i / 200)!.san)
    expect(seen.has('g4')).toBe(false)
    expect(pickMove([{ uci: 'g2g4', san: 'g4', p: 0.01 }])?.san).toBe('g4')
    expect(pickMove([])).toBeNull()
  })
  it('a low temperature sticks to the favourite', () => {
    expect(pickMove(moves, () => 0.9, 0.1)?.san).toBe('e4')
  })
})

describe('thinkTime', () => {
  it('is quick for obvious moves and capped by the clock', () => {
    expect(thinkTime({ topP: 0.9, clockMs: null, rand: () => 0 })).toBe(350)
    expect(thinkTime({ topP: 0.1, clockMs: null, rand: () => 0 })).toBe(1400)
    expect(thinkTime({ topP: 0.1, clockMs: 3000, rand: () => 0 })).toBe(100)
  })
})

describe('outcomeOf', () => {
  it('detects mate and draws', () => {
    const mate = new Chess()
    for (const m of ['f3', 'e5', 'g4', 'Qh4#']) mate.move(m)
    expect(outcomeOf(mate)).toEqual({ result: '0-1', termination: 'checkmate' })
    expect(outcomeOf(new Chess('8/8/8/8/8/5k2/8/5K2 w - - 0 1'))).toMatchObject({ result: '1/2-1/2', termination: 'insufficient material' })
    expect(outcomeOf(new Chess())).toBeNull()
  })
  it('sees a repetition from the positions so far, as each move is played on a board of its own', () => {
    const start = '4k3/8/8/8/8/8/4R3/4K3 b - - 0 40'
    const fens = [start]
    const play = (san: string) => {
      const c = new Chess(fens[fens.length - 1])
      c.move(san)
      fens.push(c.fen())
      return outcomeOf(c, fens)
    }
    for (const m of ['Kd7', 'Rd2+', 'Ke8', 'Re2+', 'Kd7', 'Rd2+', 'Ke8']) expect(play(m)).toBeNull()
    expect(play('Re2+')).toEqual({ result: '1/2-1/2', termination: 'repetition' })
  })
})

describe('botGameRecord', () => {
  it('saves a reviewable game with clocks and the right result for the user', () => {
    const g = botGameRecord({
      sans: ['f3', 'e5', 'g4', 'Qh4#'],
      clocks: [178_000, 179_500, 176_200, 178_900],
      userColor: 'black',
      userName: 'me',
      botRating: 1500,
      timeControl: '180+2',
      outcome: { result: '0-1', termination: 'checkmate' },
      date: Date.UTC(2026, 11, 15),
    })
    expect(g).toMatchObject({ userColor: 'black', userResult: 'win', timeClass: 'blitz', plies: 4, white: { name: 'Maia bot 1500', rating: 1500 } })
    expect(g.pgn).toContain('[Result "0-1"]')
    expect(parseClocks(g.pgn)).toEqual([178, 179.5, 176.2, 178.9])
    expect(clockOf('180+2')).toEqual({ base: 180_000, inc: 2000 })
    expect(clockOf('-')).toBeNull()
  })
})

describe('playing on from a review', () => {
  const fen = 'r3k2r/ppp2ppp/8/8/8/8/PPP2PPP/R3K2R b KQkq - 3 14'
  it('keeps the position, side, rating and way back in the address', () => {
    const from = { fen, color: 'black' as const, rating: 1412, back: '/review/chesscom%3A123?ply=27&o=b' }
    expect(readFromHere(new URLSearchParams(playFromHere(from).split('?')[1]))).toEqual(from)
    expect(readFromHere(new URLSearchParams())).toBeNull()
    expect(readFromHere(new URLSearchParams({ fen: 'nonsense' }))).toBeNull()
    // Checkmate: nothing left to play.
    expect(readFromHere(new URLSearchParams({ fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3' }))).toBeNull()
    expect(readFromHere(new URLSearchParams({ fen, back: 'https://example.com' }))?.back).toBe('/')
    expect([590, 1412, 1430, 2900].map(botRatingFor)).toEqual([600, 1400, 1450, 2600])
  })
  it('saves a game that reviews from that position, Black first', () => {
    const g = botGameRecord({ startFen: fen, sans: ['O-O', 'O-O', 'Rfe8'], clocks: null, userColor: 'black', userName: 'me', botRating: 1400, timeControl: '-', outcome: { result: '1-0', termination: 'resignation' }, date: 0 })
    const parsed = parseGame(g.pgn)
    expect(parsed.startFen).toBe(fen)
    expect(parsed.moves.map((m) => m.color + m.san)).toEqual(['bO-O', 'wO-O', 'bRfe8'])
    expect(g).toMatchObject({ userResult: 'loss', plies: 3 })
  })
})
