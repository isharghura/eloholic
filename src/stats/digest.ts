import type { MoveClass, MoveReview, ReviewSummary } from '../analysis/types'
import { moveScores } from '../analysis/accuracy'
import { offersAtLeast } from '../analysis/sacrifice'
import { winPercent } from '../analysis/winChance'
import type { AnalysisRecord } from '../db/db'
import { phaseOf, type Phase } from '../lib/chess'
import { errorTheme, type ErrorTheme } from './errorTheme'

/**
 * What the statistics need from a review, and nothing else.
 *
 * A review holds the engine's lines for every position, about 40 kB a game. Stats look at a
 * few values per move, so those are kept next to it, in columns: reading a year of games takes
 * a moment instead of seconds. Built from the review, which stays as it is, and safe to rebuild.
 */
export interface ReviewDigest {
  gameId: string
  /** The {@link DIGEST_VERSION} it was built with. */
  v: number
  /** The review it was built from. */
  createdAt: number
  accuracy: ReviewSummary['accuracy']
  counts: ReviewSummary['counts']
  /** One entry per move: ply, SAN, and one letter each for the class, phase and kind of error. */
  ply: Uint16Array
  san: string
  cls: string
  phase: string
  theme: string
  epBefore: Float64Array
  epAfter: Float64Array
  moveAccuracy: Float64Array
  /**
   * What each move adds to the game's accuracy (moveScores), NaN when it doesn't count. Missing
   * from a digest that a tab still on an older version saved.
   */
  moveScore?: Float64Array
  /** Plies that gave up material and kept the evaluation. */
  sacrifices: number[]
  /** What the coach note says about each error, when it names a reason: "hangs the knight on f6". */
  told: { ply: number; note: string }[]
  /** Brilliant and great moves, with what it takes to draw them. */
  best: { ply: number; fenBefore: string; uci: string }[]
  /** Black moved first: a game pasted from a set-up position. */
  blackFirst: boolean
  /** White's winning chances (percent) at the start and after each of the first {@link OPENING_PLIES} plies. */
  opening: Float64Array
}

/** Raise this when a rule below changes, and saved digests are rebuilt. */
export const DIGEST_VERSION = 3
/** Far enough for the opening report's check after move 12. */
const OPENING_PLIES = 24

const CLASSES: MoveClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder']
const PHASES: Phase[] = ['opening', 'middlegame', 'endgame']
const THEMES: (ErrorTheme | null)[] = [null, 'hung', 'threat', 'chance']
/** The labels that fault a move. */
export const ERRORS = new Set<MoveClass>(['inaccuracy', 'mistake', 'miss', 'blunder'])
const letter = (i: number) => String.fromCharCode(97 + i)
const at = (s: string, i: number) => s.charCodeAt(i) - 97

export function digestOf(a: AnalysisRecord): ReviewDigest {
  const { moves } = a
  const top = a.positions.slice(0, OPENING_PLIES + 1).map((p) => p?.lines[0])
  return {
    gameId: a.gameId,
    v: DIGEST_VERSION,
    createdAt: a.createdAt,
    accuracy: a.summary.accuracy,
    counts: a.summary.counts,
    ply: Uint16Array.from(moves, (m) => m.ply),
    san: moves.map((m) => m.san).join(' '),
    cls: moves.map((m) => letter(CLASSES.indexOf(m.cls))).join(''),
    phase: moves.map((m) => letter(PHASES.indexOf(phaseOf(m.ply, m.fenBefore)))).join(''),
    theme: moves.map((m) => letter(THEMES.indexOf(errorTheme(m)))).join(''),
    epBefore: Float64Array.from(moves, (m) => m.epBefore),
    epAfter: Float64Array.from(moves, (m) => m.epAfter),
    moveAccuracy: Float64Array.from(moves, (m) => m.accuracy),
    moveScore: Float64Array.from(moveScores(a.positions, moves), (s) => s ?? NaN),
    // Only non-captures that kept the evaluation: cheap to check, and what a sacrifice means here.
    sacrifices: moves
      .filter((m) => !m.san.includes('x') && m.epBefore - m.epAfter < 0.05 && offersAtLeast(2, m.fenBefore, m.fenAfter))
      .map((m) => m.ply),
    told: toldOf(moves),
    best: moves
      .filter((m) => m.cls === 'brilliant' || m.cls === 'great')
      .map((m) => ({ ply: m.ply, fenBefore: m.fenBefore, uci: m.uci })),
    blackFirst: moves.length > 0 && (moves[0].color === 'b') === (moves[0].ply % 2 === 1),
    opening: Float64Array.from(top, (l) => (l ? winPercent(l) : NaN)),
  }
}

/** The first sentence of a note, without the move it starts with: "hangs the knight on f6". */
export function noteGist(m: Pick<MoveReview, 'coach' | 'san'>): string {
  const first = m.coach.split(/\.(?: |$)/)[0]
  return first.startsWith(`${m.san} `) ? first.slice(m.san.length + 1) : first
}

export interface DigestMove {
  ply: number
  san: string
  cls: MoveClass
  phase: Phase
  theme: ErrorTheme | null
  epBefore: number
  epAfter: number
  accuracy: number
  /** What the move adds to the game's accuracy. Missing when it doesn't count, and in {@link movesFrom}. */
  score?: number
}

/** One side's moves straight from a review, as {@link movesOf} has them, and what their notes say. */
export function movesFrom(moves: MoveReview[], color: 'w' | 'b'): { moves: DigestMove[]; told: ReviewDigest['told'] } {
  const own = moves.filter((m) => m.color === color)
  return { moves: own.map((m) => ({ ...m, phase: phaseOf(m.ply, m.fenBefore), theme: errorTheme(m) })), told: toldOf(own) }
}

/** A miss with nothing more to say than that it was one. */
const SAYS_LITTLE = / lets (White|Black) off\.| misses the chance to punish /
const toldOf = (moves: MoveReview[]) =>
  moves.filter((m) => ERRORS.has(m.cls) && errorTheme(m) && !SAYS_LITTLE.test(m.coach)).map((m) => ({ ply: m.ply, note: noteGist(m) }))

/** One side's moves in a reviewed game. */
export function movesOf(d: ReviewDigest, color: 'white' | 'black'): DigestMove[] {
  const san = d.san.split(' ')
  const out: DigestMove[] = []
  const odd = (color === 'white') !== d.blackFirst
  for (let i = 0; i < d.ply.length; i++) {
    if ((d.ply[i] % 2 === 1) !== odd) continue
    out.push({
      ply: d.ply[i],
      san: san[i],
      cls: CLASSES[at(d.cls, i)],
      phase: PHASES[at(d.phase, i)],
      theme: THEMES[at(d.theme, i)],
      epBefore: d.epBefore[i],
      epAfter: d.epAfter[i],
      accuracy: d.moveAccuracy[i],
      score: d.moveScore && !Number.isNaN(d.moveScore[i]) ? d.moveScore[i] : undefined,
    })
  }
  return out
}
