import type { GameRecord, TimeClass } from '../db/db'
import { parseClocks, sanTokens } from '../import/pgn'
import type { Phase } from '../lib/chess'
import { siteName, type Account } from '../settings'
import { movesOf, type ReviewDigest } from './digest'

export interface Wdl {
  win: number
  draw: number
  loss: number
}

export const emptyWdl = (): Wdl => ({ win: 0, draw: 0, loss: 0 })
export const total = (w: Wdl) => w.win + w.draw + w.loss
/** Score in percent: wins + half the draws. */
export const score = (w: Wdl) => (total(w) ? ((w.win + w.draw / 2) / total(w)) * 100 : 0)

function add(w: Wdl, g: GameRecord) {
  if (g.userResult) w[g.userResult]++
}

export const userRating = (g: GameRecord) => (g.userColor === 'white' ? g.white.rating : g.black.rating)
export const oppRating = (g: GameRecord) => (g.userColor === 'white' ? g.black.rating : g.white.rating)

/** The user's accuracy for a game: our own review if present, else the platform's. */
export function userAccuracy(g: GameRecord, a?: ReviewDigest): number | undefined {
  if (!g.userColor) return undefined
  const ours = a?.accuracy[g.userColor]
  if (ours !== null && ours !== undefined) return ours
  return g.platformAccuracy?.[g.userColor]
}

/** "Sicilian Defense: Najdorf Variation" → "Sicilian Defense". */
export const openingFamily = (name?: string) => (name ? name.split(':')[0].trim() : 'Unknown')

export interface OpeningRow {
  name: string
  color: 'white' | 'black'
  games: number
  wdl: Wdl
  accuracy?: number
  lastPlayed: number
  variations: Map<string, { games: number; wdl: Wdl }>
}

export function openingStats(games: GameRecord[], analyses: Map<string, ReviewDigest>): OpeningRow[] {
  const rows = new Map<string, OpeningRow & { accSum: number; accN: number }>()
  for (const g of games) {
    if (!g.userColor || !g.userResult) continue
    const family = openingFamily(g.opening)
    const key = `${g.userColor}|${family}`
    let row = rows.get(key)
    if (!row) {
      row = { name: family, color: g.userColor, games: 0, wdl: emptyWdl(), lastPlayed: 0, variations: new Map(), accSum: 0, accN: 0 }
      rows.set(key, row)
    }
    row.games++
    add(row.wdl, g)
    row.lastPlayed = Math.max(row.lastPlayed, g.date)
    const acc = userAccuracy(g, analyses.get(g.id))
    if (acc !== undefined) {
      row.accSum += acc
      row.accN++
    }
    const vName = g.opening ?? 'Unknown'
    const v = row.variations.get(vName) ?? { games: 0, wdl: emptyWdl() }
    v.games++
    add(v.wdl, g)
    row.variations.set(vName, v)
  }
  return [...rows.values()]
    .map((r) => ({ ...r, accuracy: r.accN ? r.accSum / r.accN : undefined }))
    .sort((a, b) => b.games - a.games)
}

export interface TreeNode {
  san: string
  games: number
  wdl: Wdl
  children: Map<string, TreeNode>
}

/** Tree of the moves played in the user's games as `color`, `depth` plies deep. */
export function repertoireTree(games: GameRecord[], color: 'white' | 'black', depth = 12, filter?: (g: GameRecord) => boolean): TreeNode {
  const root: TreeNode = { san: '', games: 0, wdl: emptyWdl(), children: new Map() }
  for (const g of games) {
    if (g.userColor !== color || !g.userResult || (filter && !filter(g))) continue
    if (g.pgn.includes('[SetUp "1"]')) continue
    let node = root
    node.games++
    add(node.wdl, g)
    for (const san of sanTokens(g.pgn).slice(0, depth)) {
      let child = node.children.get(san)
      if (!child) {
        child = { san, games: 0, wdl: emptyWdl(), children: new Map() }
        node.children.set(san, child)
      }
      child.games++
      add(child.wdl, g)
      node = child
    }
  }
  return root
}

export interface Overview {
  all: Wdl
  byColor: Record<'white' | 'black', Wdl>
  byTimeClass: Partial<Record<TimeClass, Wdl>>
  terminations: { wins: Map<string, number>; losses: Map<string, number> }
  byHour: Wdl[]
  byWeekday: Wdl[]
  /** [weekday][hour], local time. */
  byWeekdayHour: Wdl[][]
  /** Your last results, oldest first (up to 10). */
  recent: ('win' | 'draw' | 'loss')[]
  byOppDiff: { label: string; wdl: Wdl }[]
  byLength: { label: string; wdl: Wdl }[]
  streak: { best: number; current: number }
}

const DIFF_BUCKETS = [
  { label: '< −200', min: -Infinity, max: -200 },
  { label: '−200 to −50', min: -200, max: -50 },
  { label: '±50', min: -50, max: 50 },
  { label: '+50 to +200', min: 50, max: 200 },
  { label: '> +200', min: 200, max: Infinity },
]
const LENGTH_BUCKETS = [
  { label: '≤ 20 moves', max: 20 },
  { label: '21–40', max: 40 },
  { label: '41–60', max: 60 },
  { label: '> 60', max: Infinity },
]

export function overview(games: GameRecord[]): Overview {
  const o: Overview = {
    all: emptyWdl(),
    byColor: { white: emptyWdl(), black: emptyWdl() },
    byTimeClass: {},
    terminations: { wins: new Map(), losses: new Map() },
    byHour: Array.from({ length: 24 }, emptyWdl),
    byWeekday: Array.from({ length: 7 }, emptyWdl),
    byWeekdayHour: Array.from({ length: 7 }, () => Array.from({ length: 24 }, emptyWdl)),
    recent: [],
    byOppDiff: DIFF_BUCKETS.map((b) => ({ label: b.label, wdl: emptyWdl() })),
    byLength: LENGTH_BUCKETS.map((b) => ({ label: b.label, wdl: emptyWdl() })),
    streak: { best: 0, current: 0 },
  }
  const chronological = [...games].sort((a, b) => a.date - b.date)
  let run = 0
  for (const g of chronological) {
    if (!g.userColor || !g.userResult) continue
    add(o.all, g)
    add(o.byColor[g.userColor], g)
    add((o.byTimeClass[g.timeClass] ??= emptyWdl()), g)
    const d = new Date(g.date)
    add(o.byHour[d.getHours()], g)
    add(o.byWeekday[d.getDay()], g)
    add(o.byWeekdayHour[d.getDay()][d.getHours()], g)
    o.recent.push(g.userResult)
    if (o.recent.length > 10) o.recent.shift()
    if (g.termination && g.userResult !== 'draw') {
      const m = g.userResult === 'win' ? o.terminations.wins : o.terminations.losses
      m.set(g.termination, (m.get(g.termination) ?? 0) + 1)
    }
    const ur = userRating(g)
    const or = oppRating(g)
    if (ur && or) {
      const diff = or - ur
      const b = DIFF_BUCKETS.findIndex((x) => diff >= x.min && diff < x.max)
      if (b >= 0) add(o.byOppDiff[b].wdl, g)
    }
    const moves = Math.ceil(g.plies / 2)
    add(o.byLength[LENGTH_BUCKETS.findIndex((x) => moves <= x.max)].wdl, g)
    run = g.userResult === 'win' ? run + 1 : 0
    o.streak.best = Math.max(o.streak.best, run)
  }
  o.streak.current = run
  return o
}

export interface RatingPoint {
  date: number
  rating: number
}

/** One rating: an account's, in one time control. Sites rate on different scales, so two accounts never share a line. */
export interface RatingLine {
  owner: string
  timeClass: TimeClass
  /** Oldest first. */
  history: RatingPoint[]
}

/** Every rating in these games, each with its own history. */
export function ratingLines(games: GameRecord[]): RatingLine[] {
  const lines = new Map<string, RatingLine>()
  for (const g of games) {
    const rating = userRating(g)
    if (g.rated === false || !rating) continue
    const key = `${g.owner}|${g.timeClass}`
    let line = lines.get(key)
    if (!line) lines.set(key, (line = { owner: g.owner, timeClass: g.timeClass, history: [] }))
    line.history.push({ date: g.date, rating })
  }
  for (const l of lines.values()) l.history.sort((a, b) => a.date - b.date)
  return [...lines.values()]
}

/** Games back that "lately" means for a rating. */
export const LATELY = 30

/** The rating to show first: the one played most in the last 30 rated games, or the latest of those that tie. */
export function mainRating(lines: RatingLine[]): RatingLine | undefined {
  const latest = lines
    .flatMap((line) => line.history.slice(-LATELY).map((p) => ({ line, date: p.date })))
    .sort((a, b) => b.date - a.date)
    .slice(0, LATELY)
  // Counted newest first, so on a tie the rating played last is kept.
  const counts = new Map<RatingLine, number>()
  for (const { line } of latest) counts.set(line, (counts.get(line) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** How much a rating moved over its last 30 games, or over all of them when there are fewer. */
export function ratingChange(history: RatingPoint[]): { by: number; games: number } | null {
  const games = Math.min(LATELY, history.length - 1)
  return games > 0 ? { by: history[history.length - 1].rating - history[history.length - 1 - games].rating, games } : null
}

/** What to call an account among `owners`: its site, or its username when another account is on the same site. */
export function accountName(owner: string, owners: string[]): string {
  const [platform, username] = owner.split(':')
  if (platform !== 'chesscom' && platform !== 'lichess') return ''
  const sameSite = new Set(owners.filter((o) => o.startsWith(`${platform}:`)))
  return sameSite.size > 1 ? username : siteName(platform as Account['platform'])
}

/** "chess.com rapid rating" when you have more than one account, else "Rapid rating". */
export function ratingTitle({ owner, timeClass }: Pick<RatingLine, 'owner' | 'timeClass'>, owners: string[]): string {
  const account = new Set(owners).size > 1 && accountName(owner, owners)
  return account ? `${account} ${timeClass} rating` : `${timeClass[0].toUpperCase()}${timeClass.slice(1)} rating`
}

export interface MistakeProfile {
  analysed: number
  perGame: Record<'inaccuracy' | 'mistake' | 'miss' | 'blunder', number>
  byPhase: { phase: string; blunders: number; mistakes: number; moves: number }[]
  lowClockBlunders: number
  accuracyTrend: { date: number; accuracy: number }[]
  /** Your average move accuracy in each phase, over reviewed games. */
  phaseAccuracy: Record<Phase, number | null>
}


const PHASE_LABEL = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' } as const

/** Mistakes by game phase and clock, from games we've reviewed. */
export function mistakeProfile(games: GameRecord[], analyses: Map<string, ReviewDigest>): MistakeProfile {
  const perGame = { inaccuracy: 0, mistake: 0, miss: 0, blunder: 0 }
  const phases = { Opening: { b: 0, m: 0, n: 0 }, Middlegame: { b: 0, m: 0, n: 0 }, Endgame: { b: 0, m: 0, n: 0 } }
  const accSum: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  const accN: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  let analysed = 0
  let lowClockBlunders = 0
  const trend: { date: number; accuracy: number }[] = []
  for (const g of games) {
    const acc = userAccuracy(g, analyses.get(g.id))
    if (acc !== undefined) trend.push({ date: g.date, accuracy: acc })
    const a = analyses.get(g.id)
    if (!a || !g.userColor) continue
    analysed++
    const clocks = parseClocks(g.pgn)
    for (const m of movesOf(a, g.userColor)) {
      const ph = m.phase
      accSum[ph] += m.accuracy
      accN[ph]++
      const p = phases[PHASE_LABEL[ph]]
      p.n++
      const { cls } = m
      if (cls in perGame) perGame[cls as keyof typeof perGame]++
      if (cls === 'blunder') {
        p.b++
        const clock = clocks[m.ply - 1]
        if (clock !== undefined && clock < 30) lowClockBlunders++
      }
      if (cls === 'mistake' || cls === 'miss') p.m++
    }
  }
  const div = Math.max(1, analysed)
  return {
    analysed,
    perGame: {
      inaccuracy: perGame.inaccuracy / div,
      mistake: perGame.mistake / div,
      miss: perGame.miss / div,
      blunder: perGame.blunder / div,
    },
    byPhase: Object.entries(phases).map(([phase, p]) => ({ phase, blunders: p.b, mistakes: p.m, moves: p.n })),
    lowClockBlunders,
    accuracyTrend: trend.sort((a, b) => a.date - b.date),
    phaseAccuracy: {
      opening: accN.opening ? accSum.opening / accN.opening : null,
      middlegame: accN.middlegame ? accSum.middlegame / accN.middlegame : null,
      endgame: accN.endgame ? accSum.endgame / accN.endgame : null,
    },
  }
}

/** Average seconds spent per move in each phase, from clock comments. */
export function timeUsage(games: GameRecord[]) {
  const buckets = [
    { label: 'Moves 1–10', sum: 0, n: 0 },
    { label: '11–25', sum: 0, n: 0 },
    { label: '26–40', sum: 0, n: 0 },
    { label: '41+', sum: 0, n: 0 },
  ]
  let timeouts = 0
  for (const g of games) {
    if (!g.userColor) continue
    if (g.userResult === 'loss' && g.termination === 'time') timeouts++
    const clocks = parseClocks(g.pgn)
    if (clocks.length < 4 || g.timeClass === 'daily') continue
    const inc = Number(g.timeControl?.split('+')[1]) || 0
    const first = g.userColor === 'white' ? 0 : 1
    for (let i = first + 2; i < clocks.length; i += 2) {
      const spent = clocks[i - 2] - clocks[i] + inc
      if (spent < 0 || spent > 600) continue
      const move = Math.floor(i / 2) + 1
      const b = move <= 10 ? 0 : move <= 25 ? 1 : move <= 40 ? 2 : 3
      buckets[b].sum += spent
      buckets[b].n++
    }
  }
  return { perMove: buckets.map((b) => ({ label: b.label, seconds: b.n ? b.sum / b.n : 0, n: b.n })), timeouts }
}
