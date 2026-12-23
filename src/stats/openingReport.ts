import type { GameRecord, OpeningEvalRecord } from '../db/db'
import type { ReviewDigest } from './digest'
import { sanTokens } from '../import/pgn'
import { emptyWdl, openingFamily, oppRating, total, userRating, type Wdl } from './compute'

/**
 * The opening report: which of the openings you already play are working.
 *
 * Results alone can't say. They depend on who you played, and 15 games of them are
 * mostly luck. So each opening is judged on two things: your score against what the
 * ratings predicted, and how you stood after move 12, which separates an opening that
 * goes wrong from games lost later on.
 */

/** The choices you make: your games as White, and your answers to each first move. */
export type Slot = 'white' | 'e4' | 'd4' | 'other'
export const SLOTS: { id: Slot; title: string }[] = [
  { id: 'white', title: 'As White' },
  { id: 'e4', title: 'As Black against 1. e4' },
  { id: 'd4', title: 'As Black against 1. d4' },
  { id: 'other', title: 'As Black against anything else' },
]

export type Verdict = 'keep' | 'fix' | 'later' | 'few' | 'unchecked'

export interface OpeningReportRow {
  name: string
  color: 'white' | 'black'
  verdict: Verdict
  /** The verdict's reason, in a sentence or two. */
  reason: string
  wdl: Wdl
  games: number
  /** Percent scored, and what the ratings predicted. */
  score: number
  expected: number
  /** How you stood after move 12, on average, over `checked` games. */
  standing?: Standing
  /** Lines still to evaluate before this opening can be judged. */
  missing: string[]
}

export interface Standing {
  checked: number
  /** Your average chance of winning there, 0–1, and the same as pawns. */
  chance: number
  pawns: number
  /** Games where you were clearly worse there. */
  worse: number
}

export interface OpeningReport {
  slots: { id: Slot; title: string; games: number; rows: OpeningReportRow[] }[]
  /** Every line still to evaluate, without repeats. */
  missing: string[]
}

/** Plies played when we look at how you stand: after move 12. */
export const CHECK_PLY = 24
/** Shorter games say nothing about the opening. */
const SHORTEST = 12
/** Fewer games than this and there's no verdict. */
export const MIN_GAMES = 8
/** Only the newest games are checked: they show how you play the opening now. */
export const MAX_CHECKED = 60

/** What White's first-move edge is worth: in results, and in winning chances at move 12. */
const FIRST_MOVE_SCORE = 0.03
const FIRST_MOVE_CHANCE = 0.02

const lines = new WeakMap<GameRecord, string[]>()
/** The game's moves as far as the check looks (SAN). */
export function openingMoves(g: GameRecord): string[] {
  let l = lines.get(g)
  if (!l) lines.set(g, (l = sanTokens(g.pgn).slice(0, CHECK_PLY)))
  return l
}

export function slotOf(g: GameRecord): Slot {
  if (g.userColor === 'white') return 'white'
  const first = openingMoves(g)[0]
  return first === 'e4' || first === 'd4' ? first : 'other'
}

/** Score (0–1) the ratings predict, with the first-move edge. */
export function expectedScore(g: GameRecord): number {
  const mine = userRating(g)
  const theirs = oppRating(g)
  const base = mine && theirs ? 1 / (1 + 10 ** ((theirs - mine) / 400)) : 0.5
  return Math.max(0, Math.min(1, base + (g.userColor === 'white' ? FIRST_MOVE_SCORE : -FIRST_MOVE_SCORE)))
}

/** Your chance of winning at the check, from the game's review or an opening check. */
function chanceAt(g: GameRecord, line: string[], analyses: Map<string, ReviewDigest>, evals: Map<string, OpeningEvalRecord>): number | undefined {
  const reviewed = analyses.get(g.id)?.opening[line.length]
  const white = reviewed === undefined || Number.isNaN(reviewed) ? evals.get(line.join(' '))?.win : reviewed
  if (white === undefined) return undefined
  return (g.userColor === 'white' ? white : 100 - white) / 100
}

/** Winning chances as pawns: the inverse of winPercent. */
export function toPawns(chance: number) {
  const c = Math.max(0.03, Math.min(0.97, chance))
  return Math.log(c / (1 - c)) / 0.368208
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
/** Standard error of the mean, with a floor on the spread so a few alike games aren't taken as certain. */
function standardError(xs: number[], floor: number) {
  const m = mean(xs)
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1))
  return Math.max(floor, sd) / Math.sqrt(xs.length)
}

export const pawnsText = (p: number) => {
  const r = Math.abs(p).toFixed(1)
  return r === '0.0' ? 'level' : `${r} ${r === '1.0' ? 'pawn' : 'pawns'} ${p > 0 ? 'ahead' : 'behind'}`
}

function judge(row: Omit<OpeningReportRow, 'verdict' | 'reason'>, diffs: number[], chances: number[]): Pick<OpeningReportRow, 'verdict' | 'reason'> {
  if (row.games < MIN_GAMES) return { verdict: 'few', reason: '' }
  const s = row.standing
  const delta = mean(diffs)
  if (!s || s.checked < MIN_GAMES) return { verdict: 'unchecked', reason: '' }

  const par = 0.5 + (row.color === 'white' ? FIRST_MOVE_CHANCE : -FIRST_MOVE_CHANCE)
  const gap = s.chance - par
  const winning = delta >= 0.05 && delta / standardError(diffs, 0.3) >= 0.7
  const losing = delta <= -0.06 && delta / standardError(diffs, 0.3) <= -1
  // Clearly behind on the engine's word alone, or behind with the results agreeing.
  const behind = gap <= -0.04 && (losing || gap / standardError(chances, 0.1) <= -1.3)
  const stand = pawnsText(s.pawns)
  if (behind) {
    // It scores anyway: a tricky opening doing its job.
    if (winning) return { verdict: 'keep', reason: `You're ${stand} after move 12 on average, but it still scores better than the ratings predict.` }
    return { verdict: 'fix', reason: `You're ${stand} after move 12 on average, and clearly worse in ${s.worse} of ${s.checked} games.` }
  }
  if (losing)
    return {
      verdict: 'later',
      reason: `You're ${stand} after move 12 on average${gap <= -0.02 ? ', which costs a little, but most of the points go later.' : '. The points go later in the game.'}`,
    }
  if (winning) return { verdict: 'keep', reason: `You're ${stand} after move 12 on average, and it scores better than the ratings predict.` }
  if (delta <= -0.04) return { verdict: 'keep', reason: `You're ${stand} after move 12 on average. Results are a little low, but that can be luck over ${row.games} games.` }
  return { verdict: 'keep', reason: `You're ${stand} after move 12 on average, and results are about what the ratings predict.` }
}

const ORDER: Record<Verdict, number> = { fix: 0, later: 1, keep: 2, unchecked: 2, few: 3 }

export function openingReport(
  games: GameRecord[],
  analyses: Map<string, ReviewDigest>,
  evals: Map<string, OpeningEvalRecord>,
): OpeningReport {
  const groups = new Map<Slot, Map<string, GameRecord[]>>(SLOTS.map((s) => [s.id, new Map()]))
  for (const g of [...games].sort((a, b) => b.date - a.date)) {
    if (!g.userColor || !g.userResult || !g.opening || g.pgn.includes('[SetUp "1"]')) continue
    const families = groups.get(slotOf(g))!
    const family = openingFamily(g.opening)
    const list = families.get(family)
    if (list) list.push(g)
    else families.set(family, [g])
  }

  const missing = new Set<string>()
  const slots = SLOTS.map(({ id, title }) => {
    const rows = [...groups.get(id)!].map(([name, list]): OpeningReportRow => {
      const wdl = emptyWdl()
      const diffs: number[] = []
      let expected = 0
      for (const g of list) {
        wdl[g.userResult!]++
        const e = expectedScore(g)
        expected += e
        diffs.push((g.userResult === 'win' ? 1 : g.userResult === 'draw' ? 0.5 : 0) - e)
      }
      const chances: number[] = []
      const need = new Set<string>()
      if (list.length >= MIN_GAMES)
        for (const g of list.filter((x) => openingMoves(x).length >= SHORTEST).slice(0, MAX_CHECKED)) {
          const line = openingMoves(g)
          const c = chanceAt(g, line, analyses, evals)
          if (c === undefined) need.add(line.join(' '))
          else chances.push(c)
        }
      for (const l of need) missing.add(l)
      const color = id === 'white' ? 'white' : 'black'
      const par = 0.5 + (color === 'white' ? FIRST_MOVE_CHANCE : -FIRST_MOVE_CHANCE)
      const row = {
        name,
        color: color as 'white' | 'black',
        wdl,
        games: list.length,
        score: ((wdl.win + wdl.draw / 2) / total(wdl)) * 100,
        expected: (expected / list.length) * 100,
        standing: chances.length
          ? { checked: chances.length, chance: mean(chances), pawns: toPawns(mean(chances)), worse: chances.filter((c) => c < par - 0.08).length }
          : undefined,
        missing: [...need],
      }
      return { ...row, ...judge(row, diffs, chances) }
    })
    rows.sort((a, b) => ORDER[a.verdict] - ORDER[b.verdict] || b.games - a.games)
    return { id, title, games: rows.reduce((n, r) => n + r.games, 0), rows }
  })
  return { slots, missing: [...missing] }
}
