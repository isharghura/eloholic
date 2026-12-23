import type { ReviewDigest } from './digest'
import type { GameRecord } from '../db/db'
import type { Account } from '../settings'
import { emptyWdl, mistakeProfile, score, timeUsage, total, userAccuracy, type OpeningRow, type Wdl } from './compute'

export interface SharedOpening {
  name: string
  color: 'white' | 'black'
  me: { games: number; score: number }
  them: { games: number; score: number }
}

/** Opening families both players use with the same colour, plus what only one of them plays. */
export function compareOpenings(mine: OpeningRow[], theirs: OpeningRow[], limit = 6) {
  const key = (r: OpeningRow) => `${r.color}|${r.name}`
  const theirMap = new Map(theirs.filter((r) => r.name !== 'Unknown').map((r) => [key(r), r]))
  const myMap = new Map(mine.filter((r) => r.name !== 'Unknown').map((r) => [key(r), r]))
  const shared: SharedOpening[] = []
  for (const [k, m] of myMap) {
    const t = theirMap.get(k)
    if (!t) continue
    shared.push({
      name: m.name,
      color: m.color,
      me: { games: m.games, score: score(m.wdl) },
      them: { games: t.games, score: score(t.wdl) },
    })
  }
  shared.sort((a, b) => b.me.games + b.them.games - (a.me.games + a.them.games))
  const only = (a: Map<string, OpeningRow>, b: Map<string, OpeningRow>) =>
    [...a.entries()]
      .filter(([k]) => !b.has(k))
      .map(([, r]) => r)
      .sort((x, y) => y.games - x.games)
      .slice(0, limit)
  return { shared, onlyMe: only(myMap, theirMap), onlyThem: only(theirMap, myMap) }
}

const opponent = (g: GameRecord) => (g.userColor === 'white' ? g.black.name : g.white.name)

/** Your games against the friend (same platform, opponent name matches their username). */
export function headToHead(myGames: GameRecord[], friend: Account) {
  const name = friend.username.toLowerCase()
  const games = myGames
    .filter((g) => g.platform === friend.platform && g.userColor && opponent(g).toLowerCase() === name)
    .sort((a, b) => b.date - a.date)
  const wdl = emptyWdl()
  for (const g of games) if (g.userResult) wdl[g.userResult]++
  return { games, wdl }
}

export interface StyleProfile {
  games: number
  avgMoves: number
  /** How decisive games end, as shares of wins and losses. */
  winsBy: { checkmate: number; resignation: number; time: number; other: number }
  lossesBy: { checkmate: number; resignation: number; time: number; other: number }
  secondsPerMove?: number
  accuracy?: number
  accuracyGames: number
  /** Inaccuracies, mistakes, misses and blunders per reviewed game. */
  errorsPerGame?: number
  blundersPerGame?: number
  reviewed: number
}

function endings(games: GameRecord[], result: 'win' | 'loss') {
  const out = { checkmate: 0, resignation: 0, time: 0, other: 0 }
  const decided = games.filter((g) => g.userResult === result)
  for (const g of decided) {
    const t = g.termination
    if (t === 'checkmate' || t === 'resignation' || t === 'time') out[t]++
    else out.other++
  }
  const n = decided.length || 1
  return { checkmate: out.checkmate / n, resignation: out.resignation / n, time: out.time / n, other: out.other / n }
}

/** A few numbers that describe how someone plays, for side-by-side comparison. */
export function styleProfile(games: GameRecord[], analyses: Map<string, ReviewDigest>): StyleProfile {
  const played = games.filter((g) => g.userColor && g.userResult)
  const time = timeUsage(played)
  const timedMoves = time.perMove.reduce((s, b) => s + b.n, 0)
  const accs = played.map((g) => userAccuracy(g, analyses.get(g.id))).filter((a): a is number => a !== undefined)
  const m = mistakeProfile(played, analyses)
  const per = m.perGame
  return {
    games: played.length,
    avgMoves: played.length ? played.reduce((s, g) => s + Math.ceil(g.plies / 2), 0) / played.length : 0,
    winsBy: endings(played, 'win'),
    lossesBy: endings(played, 'loss'),
    secondsPerMove: timedMoves ? time.perMove.reduce((s, b) => s + b.seconds * b.n, 0) / timedMoves : undefined,
    accuracy: accs.length ? accs.reduce((s, a) => s + a, 0) / accs.length : undefined,
    accuracyGames: accs.length,
    errorsPerGame: m.analysed ? per.inaccuracy + per.mistake + per.miss + per.blunder : undefined,
    blundersPerGame: m.analysed ? per.blunder : undefined,
    reviewed: m.analysed,
  }
}

/** Merge two rating histories onto one time axis for a two-line chart. */
export function mergeRatings(a: { date: number; rating: number }[], b: { date: number; rating: number }[]) {
  const rows: { date: number; me?: number; them?: number }[] = [
    ...a.map((r) => ({ date: r.date, me: r.rating })),
    ...b.map((r) => ({ date: r.date, them: r.rating })),
  ]
  return rows.sort((x, y) => x.date - y.date)
}

export const wdlScore = (w: Wdl) => (total(w) ? score(w) : undefined)
