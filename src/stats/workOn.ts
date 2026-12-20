import type { AnalysisRecord, GameRecord } from '../db/db'
import type { MoveReview } from '../analysis/types'
import { parseClocks } from '../import/pgn'
import { phaseOf, type Phase } from '../lib/chess'

/**
 * "Things to work on": the habits that cost you the most in your recent reviewed games,
 * each with an example from your own games and something to practise.
 *
 * Every error (mistake, miss or blunder) is sorted into one theme from the review's own
 * coach note, which already names the reason ("hangs your knight", "misses a fork").
 * Themes are ranked by how many of your games they turned up in, weighted by how much
 * they cost, so a habit that shows up in 7 of 20 games beats one bad game.
 */

export type Theme = 'hanging' | 'tactics' | 'mateThreats' | 'missedMate' | 'timeTrouble' | 'converting' | 'opening' | 'endgame'

export interface WorkOnItem {
  theme: Theme
  title: string
  /** "In 7 of your last 20 games…" */
  evidence: string
  /** One habit to try, in a sentence. */
  tip: string
  /** Games it turned up in, of `games`. */
  count: number
  /** The newest time it happened. */
  example: { gameId: string; ply: number; san: string }
  /** The first time it happened in each game, by game id. */
  byGame: Record<string, { ply: number; san: string }>
  /** Where to practise it, when there's somewhere better than the example. */
  practice?: { label: string; to: string }
}

export interface WorkOn {
  /** Reviewed games looked at (up to {@link RECENT}). */
  games: number
  items: WorkOnItem[]
}

export const RECENT = 20
/** Fewer reviewed games than this and the themes are mostly noise. */
export const MIN_GAMES = 5

const ERROR_CLASSES = new Set(['mistake', 'miss', 'blunder'])

/** The theme of one error, from its coach note (see coachText in analysis/coach.ts). */
export function errorTheme(m: Pick<MoveReview, 'coach' | 'cls'>): 'hanging' | 'tactics' | 'mateThreats' | 'missedMate' | null {
  const t = m.coach
  if (/ allows mate in /.test(t)) return 'mateThreats'
  if (/ misses mate in | still mates, but there was mate/.test(t)) return 'missedMate'
  if (/ hangs your | loses material\./.test(t)) return 'hanging'
  if (/ misses a fork | misses a chance to win material | misses the chance to punish/.test(t) || m.cls === 'miss') return 'tactics'
  return null
}

const COPY: Record<Theme, { title: string; tip: string; weight: number }> = {
  hanging: {
    title: 'Leaving pieces to be taken',
    tip: 'Before you move, ask what your opponent can capture next, and whether it’s defended enough.',
    weight: 1.2,
  },
  tactics: {
    title: 'Missing tactics',
    tip: 'Each move, look at every check, capture and threat for you first. That’s where forks and free pieces hide.',
    weight: 1,
  },
  mateThreats: {
    title: 'Walking into mate',
    tip: 'Before you move, list your opponent’s checks. A mate threat always starts with one.',
    weight: 1.4,
  },
  missedMate: {
    title: 'Missing mates',
    tip: 'When the enemy king is short of squares, try every check before anything else.',
    weight: 1.1,
  },
  timeTrouble: {
    title: 'Errors when the clock runs low',
    tip: 'Spend less time early on so you keep a reserve: aim to have a third of your time left after move 30.',
    weight: 1,
  },
  converting: {
    title: 'Letting winning games slip',
    tip: 'When you’re winning, trade pieces, take away counterplay and check your opponent’s threats before going for more.',
    weight: 1.3,
  },
  opening: {
    title: 'Opening errors',
    tip: 'Drill the lines you actually play. Your opening slips come back as puzzles.',
    weight: 0.9,
  },
  endgame: {
    title: 'Endgame errors',
    tip: 'With few pieces left, slow down: activate your king and count each pawn race before you push.',
    weight: 0.9,
  },
}

/** Below this much time (seconds) a move counts as played in time trouble; scaled down for bullet. */
function lowClock(g: GameRecord): number {
  const base = Number(g.timeControl?.split('+')[0])
  return base > 0 ? Math.min(30, base * 0.1) : 30
}

export function workOn(allGames: GameRecord[], analyses: Map<string, AnalysisRecord>, max = 3): WorkOn {
  const games = allGames
    .filter((g) => g.userColor && analyses.has(g.id))
    .sort((a, b) => b.date - a.date)
    .slice(0, RECENT)
  if (games.length < MIN_GAMES) return { games: games.length, items: [] }

  const seen = new Map<Theme, { games: Set<string>; errors: number; example: WorkOnItem['example']; exampleDate: number; byGame: WorkOnItem['byGame'] }>()
  const hit = (theme: Theme, g: GameRecord, m: MoveReview) => {
    const s = seen.get(theme) ?? { games: new Set(), errors: 0, example: { gameId: g.id, ply: m.ply, san: m.san }, exampleDate: -Infinity, byGame: {} }
    s.games.add(g.id)
    s.errors++
    s.byGame[g.id] ??= { ply: m.ply, san: m.san }
    // Games are newest first; within a game keep the first error, the one that started the trouble.
    if (g.date > s.exampleDate) {
      s.example = { gameId: g.id, ply: m.ply, san: m.san }
      s.exampleDate = g.date
    }
    seen.set(theme, s)
  }

  const phaseErrors: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  const phaseMoves: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 }
  for (const g of games) {
    const a = analyses.get(g.id)!
    const me = g.userColor === 'white' ? 'w' : 'b'
    const clocks = parseClocks(g.pgn)
    const limit = lowClock(g)
    let wasWinning = false
    for (const m of a.moves) {
      if (m.color !== me) continue
      const phase = phaseOf(m.ply, m.fenBefore)
      phaseMoves[phase]++
      if (m.epBefore >= 0.85) wasWinning = true
      if (!ERROR_CLASSES.has(m.cls)) continue
      phaseErrors[phase]++
      const theme = errorTheme(m)
      if (theme) hit(theme, g, m)
      const clock = clocks[m.ply - 1]
      if (clock !== undefined && clock < limit) hit('timeTrouble', g, m)
      if (phase === 'opening') hit('opening', g, m)
      if (phase === 'endgame') hit('endgame', g, m)
      // A winning position thrown away: this error dropped it below clearly winning in a game you didn't win.
      if (wasWinning && g.userResult !== 'win' && m.epBefore >= 0.7 && m.epAfter < 0.6) hit('converting', g, m)
    }
  }

  // A phase only counts when your error rate there is clearly above the other phases'.
  const rate = (p: Phase) => (phaseMoves[p] ? phaseErrors[p] / phaseMoves[p] : 0)
  const overall = (phaseErrors.opening + phaseErrors.middlegame + phaseErrors.endgame) / Math.max(1, phaseMoves.opening + phaseMoves.middlegame + phaseMoves.endgame)
  for (const p of ['opening', 'endgame'] as const) if (phaseMoves[p] < 40 || rate(p) < overall * 1.3) seen.delete(p)

  const n = games.length
  const items: WorkOnItem[] = [...seen.entries()]
    .filter(([, s]) => s.games.size >= 2)
    .map(([theme, s]) => ({ theme, s, score: s.games.size * COPY[theme].weight + s.errors * 0.1 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map(({ theme, s }) => ({
      theme,
      title: COPY[theme].title,
      evidence: evidence(theme, s.games.size, s.errors, n),
      tip: COPY[theme].tip,
      count: s.games.size,
      example: s.example,
      byGame: s.byGame,
      practice: PRACTICE[theme],
    }))
  return { games: n, items }
}

const PRACTICE: Partial<Record<Theme, WorkOnItem['practice']>> = {
  tactics: { label: 'Practise your missed tactics', to: '/puzzles?train=tactic' },
  hanging: { label: 'Practise puzzles from your games', to: '/puzzles?train=tactic' },
  missedMate: { label: 'Practise puzzles from your games', to: '/puzzles?train=tactic' },
  opening: { label: 'Drill your opening slips', to: '/puzzles?train=drill' },
}

function evidence(theme: Theme, games: number, errors: number, of: number): string {
  const inGames = `${games} of your last ${of} games`
  switch (theme) {
    case 'hanging':
      return `You left material en prise in ${inGames}.`
    case 'tactics':
      return `You missed a tactic in ${inGames}.`
    case 'mateThreats':
      return `You allowed a forced mate in ${inGames}.`
    case 'missedMate':
      return `You had a forced mate and missed it in ${inGames}.`
    case 'timeTrouble':
      return `${errors} ${errors === 1 ? 'error' : 'errors'} with almost no time left, in ${inGames}.`
    case 'converting':
      return `You were winning and didn’t win in ${inGames}.`
    case 'opening':
      return `${errors} errors in the first 12 moves, in ${inGames}.`
    case 'endgame':
      return `${errors} endgame errors, in ${inGames}: more often than in the rest of the game.`
  }
}
