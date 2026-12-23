import type { MoveClass } from '../analysis/types'
import type { GameRecord, PuzzleAttempt, TimeClass } from '../db/db'
import { accountKey, type Account } from '../settings'
import { isFriendGame } from '../import/owner'
import type { Phase } from '../lib/chess'
import { movesOf, type ReviewDigest } from './digest'
import { score, type Wdl } from '../stats/compute'

const DAY = 86400_000

/** Your own games: not friends', not bot games. With no accounts yet, every imported game counts. */
export function myGames(all: GameRecord[], accounts: Account[]): GameRecord[] {
  const owners = new Set(accounts.map(accountKey))
  return all.filter(
    (g) => g.userColor && !isFriendGame(g) && !g.id.startsWith('pgn:bot-') && (owners.size === 0 ? g.owner !== '' : owners.has(g.owner)),
  )
}

/** Monday 00:00 (local time) of the week containing `t`. */
export function weekStart(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  const back = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - back)
  return d.getTime()
}

export interface WeekReport {
  start: number
  end: number
  games: number
  wdl: Wdl
  score: number | null
  accuracy: number | null
  reviewed: number
  prev: { games: number; score: number | null; accuracy: number | null }
  rating: { timeClass: TimeClass; from: number; to: number } | null
  bestMove: { gameId: string; ply: number; san: string; cls: MoveClass; fenBefore: string; uci: string; opponent: string } | null
  mistakesByPhase: { phase: Phase; count: number } | null
  puzzlesSolved: number
}

const BEST_ORDER: MoveClass[] = ['brilliant', 'great']

function weekStats(games: GameRecord[], analyses: Map<string, ReviewDigest>) {
  const wdl: Wdl = { win: 0, draw: 0, loss: 0 }
  let accSum = 0
  let accN = 0
  for (const g of games) {
    if (g.userResult) wdl[g.userResult]++
    const acc = analyses.get(g.id)?.accuracy[g.userColor!]
    if (acc !== null && acc !== undefined) {
      accSum += acc
      accN++
    }
  }
  const n = wdl.win + wdl.draw + wdl.loss
  return { wdl, score: n ? score(wdl) : null, accuracy: accN ? accSum / accN : null, reviewed: accN }
}

export function weeklyReport(opts: {
  now: number
  games: GameRecord[]
  analyses: Map<string, ReviewDigest>
  puzzleAttempts?: PuzzleAttempt[]
  /** 0 = this week, 1 = last week, … */
  weeksAgo?: number
}): WeekReport {
  const start = weekStart(opts.now) - (opts.weeksAgo ?? 0) * 7 * DAY
  // Days are not always 24h (DST), so step by calendar week.
  const end = weekStart(start + 8 * DAY)
  const prevStart = weekStart(start - DAY)
  const mine = opts.games.filter((g) => g.userColor)
  const inWeek = mine.filter((g) => g.date >= start && g.date < end).sort((a, b) => a.date - b.date)
  const prevWeek = mine.filter((g) => g.date >= prevStart && g.date < start)
  const cur = weekStats(inWeek, opts.analyses)
  const prev = weekStats(prevWeek, opts.analyses)

  // Rating change in the time control you played most this week.
  const byTc = new Map<TimeClass, GameRecord[]>()
  for (const g of inWeek) if (g.rated !== false && g[g.userColor!].rating) byTc.set(g.timeClass, [...(byTc.get(g.timeClass) ?? []), g])
  const [tc, tcGames] = [...byTc.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? []
  let rating: WeekReport['rating'] = null
  if (tc && tcGames) {
    const before = mine
      .filter((g) => g.timeClass === tc && g.date < start && g[g.userColor!].rating)
      .sort((a, b) => b.date - a.date)[0]
    const first = before ?? tcGames[0]
    const last = tcGames[tcGames.length - 1]
    rating = { timeClass: tc, from: first[first.userColor!].rating!, to: last[last.userColor!].rating! }
  }

  let bestMove: WeekReport['bestMove'] = null
  let bestRank = Infinity
  const phases = new Map<Phase, number>()
  for (const g of inWeek) {
    const a = opts.analyses.get(g.id)
    if (!a) continue
    for (const m of movesOf(a, g.userColor!)) {
      const rank = BEST_ORDER.indexOf(m.cls)
      // Ties go to the later game: the newest highlight.
      const b = a.best.find((x) => x.ply === m.ply)
      if (b && rank >= 0 && rank <= bestRank) {
        bestRank = rank
        const opp = g.userColor === 'white' ? g.black : g.white
        bestMove = { gameId: g.id, ply: m.ply, san: m.san, cls: m.cls, fenBefore: b.fenBefore, uci: b.uci, opponent: opp.name }
      }
      if (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss') {
        phases.set(m.phase, (phases.get(m.phase) ?? 0) + 1)
      }
    }
  }
  const worst = [...phases.entries()].sort((a, b) => b[1] - a[1])[0]

  const solved = new Set((opts.puzzleAttempts ?? []).filter((t) => t.success && t.at >= start && t.at < end).map((t) => t.puzzleId))

  return {
    start,
    end,
    games: inWeek.length,
    wdl: cur.wdl,
    score: cur.score,
    accuracy: cur.accuracy,
    reviewed: cur.reviewed,
    prev: { games: prevWeek.length, score: prev.score, accuracy: prev.accuracy },
    rating,
    bestMove,
    mistakesByPhase: worst ? { phase: worst[0], count: worst[1] } : null,
    puzzlesSolved: solved.size,
  }
}
