import { describe, expect, it } from 'vitest'
import type { GameRecord } from '../db/db'
import { accountName, mainRating, openingFamily, openingStats, overview, ratingChange, ratingLines, ratingTitle, repertoireTree, score, timeUsage } from './compute'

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
    date: Date.UTC(2026, 0, n),
    pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
    plies: 4,
    ...p,
  }
}

describe('stats', () => {
  const games = [
    game({ opening: 'Italian Game: Giuoco Piano', termination: 'checkmate' }),
    game({ opening: 'Italian Game: Two Knights', userResult: 'loss', result: '0-1', termination: 'time' }),
    game({ opening: 'Italian Game', userResult: 'draw', result: '1/2-1/2' }),
    game({
      opening: 'Sicilian Defense: Najdorf',
      userColor: 'black',
      pgn: '1. e4 c5 0-1',
      black: { name: 'me', rating: 1500 },
      white: { name: 'them', rating: 1800 },
      result: '0-1',
    }),
  ]

  it('scores wins, draws and losses', () => {
    expect(score({ win: 1, draw: 1, loss: 2 })).toBe(37.5)
  })

  it('summarises results, terminations, opponent strength and streaks', () => {
    const o = overview(games)
    expect(o.all).toEqual({ win: 2, draw: 1, loss: 1 })
    expect(o.byColor.black).toEqual({ win: 1, draw: 0, loss: 0 })
    expect(o.terminations.losses.get('time')).toBe(1)
    expect(o.byOppDiff.find((b) => b.label === '+50 to +200')!.wdl.win).toBe(0)
    expect(o.byOppDiff.find((b) => b.label === '> +200')!.wdl.win).toBe(1)
    expect(o.streak.current).toBe(1)
  })

  it('groups openings by family and colour', () => {
    expect(openingFamily('Italian Game: Giuoco Piano')).toBe('Italian Game')
    const rows = openingStats(games, new Map())
    const italian = rows.find((r) => r.name === 'Italian Game')!
    expect(italian.color).toBe('white')
    expect(italian.games).toBe(3)
    expect(italian.variations.size).toBe(3)
  })

  it('builds the repertoire tree from the moves played', () => {
    const tree = repertoireTree(games, 'white', 4)
    expect(tree.games).toBe(3)
    expect(tree.children.get('e4')!.children.get('e5')!.games).toBe(3)
  })

  it('measures time spent per move from clocks', () => {
    const g = game({
      timeControl: '180+2',
      pgn: '1. e4 {[%clk 0:03:00]} e5 {[%clk 0:03:00]} 2. Nf3 {[%clk 0:02:55]} Nc6 {[%clk 0:02:58]} 3. Bc4 {[%clk 0:02:45]} 1-0',
    })
    const t = timeUsage([g])
    // White: 180 → 175 (+2 inc) = 7s, 175 → 165 (+2) = 12s
    expect(t.perMove[0].seconds).toBeCloseTo(9.5)
  })
})

describe('ratings', () => {
  const rated = (owner: string, rating: number, p: Partial<GameRecord> = {}) => game({ owner, timeClass: 'rapid', white: { name: 'me', rating }, ...p })
  const cc = 'chesscom:me'
  const li = 'lichess:me'

  it('never puts two sites or two time controls on one line', () => {
    const lines = ratingLines([rated(li, 1720), rated(cc, 1110), rated(li, 1730), rated(cc, 1120), rated(cc, 900, { timeClass: 'blitz' })])
    expect(lines.map((l) => [l.owner, l.timeClass, l.history.map((p) => p.rating)])).toEqual([
      [li, 'rapid', [1720, 1730]],
      [cc, 'rapid', [1110, 1120]],
      [cc, 'blitz', [900]],
    ])
  })

  it('puts games in order and leaves out the ones that were not rated', () => {
    const [a, b, c] = [rated(cc, 1100), rated(cc, 1500, { rated: false }), rated(cc, 1110)]
    expect(ratingLines([c, b, a])[0].history.map((p) => p.rating)).toEqual([1100, 1110])
  })

  it('starts on the rating played most lately, not the one with most games ever', () => {
    const lines = ratingLines([...Array.from({ length: 50 }, () => rated(li, 1700)), ...Array.from({ length: 20 }, () => rated(cc, 1300))])
    expect(mainRating(lines)?.owner).toBe(cc)
    expect(mainRating([])).toBeUndefined()
  })

  it('starts on the rating played last when two are even', () => {
    expect(mainRating(ratingLines([rated(cc, 1300), rated(li, 1700)]))?.owner).toBe(li)
    expect(mainRating(ratingLines([rated(li, 1700), rated(cc, 1300)]))?.owner).toBe(cc)
  })

  it('measures the change over 30 games, or over what there is', () => {
    const line = (count: number) => Array.from({ length: count }, (_, i) => ({ date: i, rating: 1000 + i }))
    expect(ratingChange(line(50))).toEqual({ by: 30, games: 30 })
    expect(ratingChange(line(15))).toEqual({ by: 14, games: 14 })
    expect(ratingChange(line(1))).toBeNull()
  })

  it('names an account by its site, or its username when the site has two', () => {
    expect(accountName(cc, [cc, li])).toBe('chess.com')
    expect(accountName(cc, [cc, 'chesscom:other', li])).toBe('me')
    expect(accountName(li, [cc, 'chesscom:other', li])).toBe('lichess')
  })

  it('says which site a rating is from only when there is more than one account', () => {
    expect(ratingTitle({ owner: cc, timeClass: 'rapid' }, [cc, li])).toBe('chess.com rapid rating')
    expect(ratingTitle({ owner: cc, timeClass: 'rapid' }, [cc, cc])).toBe('Rapid rating')
  })
})
