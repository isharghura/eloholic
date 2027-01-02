import type { GameRecord, TimeClass } from '../db/db'
import { parseClocks } from '../import/pgn'
import { ERRORS, movesOf, type DigestMove, type ReviewDigest } from './digest'

/**
 * "Why you lost": the move that decided each of your recent losses, and the one reason for it.
 *
 * Counting every error says how often you slip. This only looks at the move that lost the game,
 * so the reason at the top of the list is the one that costs you the most games.
 */
export type LossCause = 'clock' | 'rushed' | 'hung' | 'threat' | 'chance' | 'opening' | 'endgame' | 'misjudged' | 'gaveUp'

export interface Loss {
  gameId: string
  date: number
  opponent: string
  cause: LossCause
  /** The move to look at, and what to say about it: "Nf6", "hangs the knight on f6". */
  ply: number
  san: string
  what: string
}

export interface WhyLost {
  timeClass: TimeClass
  /** Your newest rated losses in that time control, up to {@link RECENT}, and the ones not reviewed yet. */
  games: number
  unreviewed: string[]
  /** Each reason with its losses, newest first; the most common reason first. */
  causes: { cause: LossCause; losses: Loss[] }[]
  /** Reviewed losses where you were winning at some point. */
  wasWinning: number
}

export const RECENT = 20
/** Fewer reviewed losses than this and the reasons are mostly luck. */
export const MIN_LOSSES = 5

export const CAUSES: Record<LossCause, { title: string; tip: string; practice?: { label: string; to: string } }> = {
  hung: {
    title: 'Hung a piece',
    tip: 'Before you move, ask what your opponent could take next, and whether it’s defended.',
    practice: { label: 'Practise your mistakes', to: '/puzzles?train=tactic' },
  },
  threat: {
    title: 'Missed their threat',
    tip: 'After each move your opponent makes, ask what it threatens before you go back to your own plan.',
    practice: { label: 'Practise your mistakes', to: '/puzzles?train=tactic' },
  },
  chance: {
    title: 'Missed your chance',
    tip: 'You had something better in these. Look at your checks, captures and threats before any other move.',
    practice: { label: 'Practise your mistakes', to: '/puzzles?train=tactic' },
  },
  rushed: {
    title: 'Moved too fast',
    tip: 'You had plenty of time in these. Before you let go of the piece, look for your opponent’s best reply.',
  },
  clock: {
    title: 'Ran low on time',
    tip: 'Play the early moves faster, and aim to have a third of your time left after move 30.',
  },
  opening: {
    title: 'Went wrong in the opening',
    tip: 'Learn one more move of the openings you already play.',
    practice: { label: 'Drill your opening mistakes', to: '/puzzles?train=drill' },
  },
  endgame: {
    title: 'Went wrong in the endgame',
    tip: 'With few pieces left, bring your king up, and count a pawn race before you start it.',
  },
  misjudged: {
    title: 'Misjudged the position',
    tip: 'Nothing was simply left to take here. Open one and see what the better move did.',
  },
  gaveUp: {
    title: 'Gave up too early',
    tip: 'You could still have played on in these. Your opponents make mistakes too.',
  },
}
const ORDER = Object.keys(CAUSES) as LossCause[]

/** With at least this chance (expected points) you're still in the game. */
const STILL_IN_IT = 0.4
/** A move that costs this much can decide a game: what a mistake costs. */
const DECISIVE = 0.1
/** What the review's notes call winning and losing (STANDING in analysis/reasons.ts): about 3 pawns. */
const WINNING = 0.75
const LOSING = 0.25

/**
 * The move that lost the game: the costliest error between the last time you were still in it and
 * the game being lost. Null when the position went bad a little at a time. Only a move the review
 * faults counts, and none after the game was lost: there the score can fall, or bounce, whatever you play.
 */
export function decidingMove(moves: DigestMove[]): DigestMove | null {
  const from = Math.max(0, moves.findLastIndex((m) => m.epBefore >= STILL_IN_IT))
  let worst: DigestMove | null = null
  for (const m of moves.slice(from)) {
    if (ERRORS.has(m.cls) && (!worst || cost(m) > cost(worst))) worst = m
    if (m.epAfter < LOSING) break
  }
  return worst && cost(worst) >= DECISIVE ? worst : null
}
const cost = (m: DigestMove) => m.epBefore - m.epAfter

/** Seconds left before the move at `ply` and seconds spent on it, when the game has clock times. */
function clockAt(g: GameRecord, ply: number): { left: number; spent: number; base: number; inc: number } | null {
  const [base, inc = 0] = (g.timeControl ?? '').split('+').map(Number)
  const clocks = parseClocks(g.pgn)
  const left = clocks[ply - 3]
  const after = clocks[ply - 1]
  if (!(base > 0) || left === undefined || after === undefined) return null
  return { left, spent: Math.max(0, left - after + inc), base, inc }
}

/** Almost no time left: 30 seconds, or a tenth of the starting time in faster games. */
const low = (c: { left: number; base: number }) => c.left < Math.min(30, c.base * 0.1)
/**
 * Played at once with time to think: 2 seconds in a 10 minute game, never over 3. Bullet is always fast.
 * Any looser and a third of all moves would count (club games on lichess, January 2027).
 */
const rushed = (c: { left: number; spent: number; base: number; inc: number }) =>
  c.base >= 180 && c.left >= c.base / 3 && c.spent <= Math.min(3, 0.15 * (c.base / 40 + c.inc))

const seconds = (s: number) => (s < 1.5 ? '1 second' : `${Math.round(s)} seconds`)
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const standing = (ep: number) => (ep >= WINNING ? 'winning' : ep >= 0.6 ? 'better' : ep >= STILL_IN_IT ? 'even' : ep >= LOSING ? 'worse' : 'losing')

/** Why this game was lost, from your own moves in it. Null without any. */
export function lossOf(g: GameRecord, moves: DigestMove[], told: ReviewDigest['told']): Omit<Loss, 'gameId' | 'date' | 'opponent'> | null {
  const last = moves.at(-1)
  if (!last) return null
  const at = (m: DigestMove) => ({ ply: m.ply, san: m.san })

  // Not lost on the board: the clock ran out, or you stopped playing.
  if (last.epAfter >= STILL_IN_IT && g.termination !== 'checkmate') {
    const position = `${standing(last.epAfter) === 'even' ? 'an' : 'a'} ${standing(last.epAfter)} position`
    if (g.termination === 'time') return { cause: 'clock', ...at(last), what: `was your last move: time ran out in ${position}` }
    return { cause: 'gaveUp', ...at(last), what: `was your last move, in ${position}` }
  }

  const m = decidingMove(moves)
  if (!m) {
    const from = moves[Math.max(0, moves.findLastIndex((x) => x.epBefore >= STILL_IN_IT))]
    return { cause: 'misjudged', ...at(from), what: 'is where it started to slip, a little at a time' }
  }
  const c = clockAt(g, m.ply)
  if (c && low(c)) return { cause: 'clock', ...at(m), what: `played with ${mmss(c.left)} left` }
  if (c && rushed(c)) return { cause: 'rushed', ...at(m), what: `played in ${seconds(c.spent)} with ${mmss(c.left)} left` }
  const [was, is] = [standing(m.epBefore), standing(m.epAfter)]
  const shift = was === is ? 'made it much worse' : `took you from ${was} to ${is}`
  const what = told.find((t) => t.ply === m.ply)?.note ?? shift
  if (m.theme) return { cause: m.theme, ...at(m), what }
  return { cause: m.phase === 'middlegame' ? 'misjudged' : m.phase, ...at(m), what: shift }
}

/** Rated games only: casual ones are often played for fun, or to try something. A pasted game doesn't say, so it's left out. */
const lost = (g: GameRecord) => g.rated === true && g.userResult === 'loss' && !!g.userColor && g.plies >= 4

/** The time controls you've lost rated games in, most played lately first. */
export function lostTimeClasses(games: GameRecord[]): TimeClass[] {
  const lately = games.filter((g) => g.rated).sort((a, b) => b.date - a.date).slice(0, 30)
  const played = (t: TimeClass) => lately.filter((g) => g.timeClass === t).length
  const classes = [...new Set(games.filter(lost).map((g) => g.timeClass))].filter((t) => t !== 'unknown')
  return classes.sort((a, b) => played(b) - played(a))
}

/** Why you lost your newest rated games in one time control (the one you play most, unless you pick). Null with no losses. */
export function whyLost(games: GameRecord[], digests: Map<string, ReviewDigest>, pick?: TimeClass): WhyLost | null {
  const classes = lostTimeClasses(games)
  const timeClass = pick && classes.includes(pick) ? pick : classes[0]
  if (!timeClass) return null
  const recent = games
    .filter((g) => lost(g) && g.timeClass === timeClass)
    .sort((a, b) => b.date - a.date)
    .slice(0, RECENT)
  const byCause = new Map<LossCause, Loss[]>()
  let wasWinning = 0
  for (const g of recent) {
    const d = digests.get(g.id)
    const moves = d ? movesOf(d, g.userColor!) : []
    const loss = d && lossOf(g, moves, d.told)
    if (!loss) continue
    if (moves.some((m) => m.epBefore >= WINNING)) wasWinning++
    const list = byCause.get(loss.cause) ?? []
    list.push({ gameId: g.id, date: g.date, opponent: (g.userColor === 'white' ? g.black : g.white).name, ...loss })
    byCause.set(loss.cause, list)
  }
  return {
    timeClass,
    games: recent.length,
    unreviewed: recent.filter((g) => !digests.has(g.id)).map((g) => g.id),
    causes: ORDER.filter((c) => byCause.has(c))
      .map((cause) => ({ cause, losses: byCause.get(cause)! }))
      .sort((a, b) => b.losses.length - a.losses.length),
    wasWinning,
  }
}
