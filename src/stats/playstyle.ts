import { sacrificeValue } from '../analysis/sacrifice'
import type { AnalysisRecord, GameRecord } from '../db/db'
import { parseClocks, sanTokens } from '../import/pgn'
import { phaseOf } from '../lib/chess'

/** Each trait is 0–100, where 50 is a typical club player. */
export interface Traits {
  /** Captures, checks, sacrifices, pawn storms and early queen sorties. */
  aggression: number
  /** Your best moves are forcing (captures/checks) rather than quiet. */
  tactics: number
  /** Few big swings or blunders, early castling. */
  solidity: number
  /** How quickly you move, relative to the time control. */
  speed: number
  /** Endgame accuracy relative to the rest of your game. */
  endgame: number
}

export type Archetype = 'attacker' | 'riskTaker' | 'carefulAttacker' | 'positional' | 'defender' | 'endgame' | 'allRounder'

export const ARCHETYPES: Record<Archetype, { name: string; blurb: string }> = {
  attacker: { name: 'All-out attacker', blurb: 'You attack early and accept risk to do it.' },
  riskTaker: { name: 'Risk taker', blurb: 'You give up material for the initiative, sometimes at the cost of your own king.' },
  carefulAttacker: { name: 'Careful attacker', blurb: 'You attack, but only once the tactics work.' },
  positional: { name: 'Positional player', blurb: 'You play quiet moves and win with small edges and good structure.' },
  defender: { name: 'Solid defender', blurb: 'You castle early, leave few weaknesses and are hard to break down.' },
  endgame: { name: 'Endgame player', blurb: 'You play your best chess in long endgames.' },
  allRounder: { name: 'All-rounder', blurb: 'No single trait stands out in your games.' },
}

export interface Playstyle {
  traits: Traits
  archetype: Archetype
  /** Games behind the move-based traits, and reviewed games behind the rest. */
  games: number
  reviewed: number
}

/** Map `x` from a typical range [lo, hi] onto 0–100 (lo → 20, hi → 80), clamped. */
function scale(x: number, lo: number, hi: number) {
  const t = (x - lo) / (hi - lo)
  return Math.round(Math.max(0, Math.min(100, 20 + t * 60)))
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)

/**
 * A profile of how you play. Move-based traits come from every game's PGN;
 * tactics, solidity and endgame need reviewed games and stay at 50 without them.
 * The ranges below are rough club-level norms, so treat the result as a
 * rough guide.
 */
export function playstyle(games: GameRecord[], analyses: Map<string, AnalysisRecord>, maxReviewed = 100): Playstyle | null {
  const mine = games.filter((g) => g.userColor)
  if (mine.length < 10) return null

  // --- From moves alone ---
  let moves = 0
  let forcing = 0
  let earlyQueen = 0
  let pushes = 0
  let castledEarly = 0
  let castled = 0
  const speedRatios: number[] = []
  for (const g of mine) {
    const sans = sanTokens(g.pgn)
    const first = g.userColor === 'white' ? 0 : 1
    let castleMove: number | null = null
    for (let i = first, n = 1; i < sans.length; i += 2, n++) {
      const san = sans[i]
      moves++
      if (san.includes('x') || san.includes('+')) forcing++
      if (n <= 8 && san.startsWith('Q')) earlyQueen++
      // Pawn advances into the opponent's half (rank 5+ for White, 4- for Black).
      const m = /^([a-h])(\d)/.exec(san)
      if (m && !san.includes('x')) {
        const rank = Number(m[2])
        if (g.userColor === 'white' ? rank >= 5 : rank <= 4) pushes++
      }
      if (castleMove === null && san.startsWith('O-O')) castleMove = n
    }
    if (castleMove !== null) {
      castled++
      if (castleMove <= 10) castledEarly++
    }
    // Speed: average time per move as a share of a "fair" budget (base / 40 + increment).
    const [base, inc] = (g.timeControl ?? '').split('+').map(Number)
    const clocks = parseClocks(g.pgn)
    if (base > 0 && g.timeClass !== 'daily' && clocks.length >= 20) {
      const spent: number[] = []
      for (let i = first + 2; i < clocks.length; i += 2) {
        const s = clocks[i - 2] - clocks[i] + (inc || 0)
        if (s >= 0 && s < 600) spent.push(s)
      }
      if (spent.length) speedRatios.push(mean(spent) / (base / 40 + (inc || 0)))
    }
  }

  // --- From reviews ---
  const reviewed = mine
    .filter((g) => analyses.has(g.id))
    .sort((a, b) => b.date - a.date)
    .slice(0, maxReviewed)
  let swings = 0
  let blunders = 0
  let reviewedMoves = 0
  let sacrifices = 0
  let goodMoves = 0
  let goodForcing = 0
  const endgameAcc: number[] = []
  const otherAcc: number[] = []
  for (const g of reviewed) {
    const a = analyses.get(g.id)!
    const me = g.userColor === 'white' ? 'w' : 'b'
    for (const m of a.moves) {
      if (m.color !== me) continue
      reviewedMoves++
      const loss = m.epBefore - m.epAfter
      if (loss >= 0.1) swings++
      if (m.cls === 'blunder') blunders++
      if (m.cls === 'brilliant' || m.cls === 'great' || m.cls === 'best') {
        goodMoves++
        if (m.san.includes('x') || m.san.includes('+')) goodForcing++
      }
      // Only look for sacrifices among non-captures that kept the evaluation: cheap and meaningful.
      if (!m.san.includes('x') && loss < 0.05 && sacrificeValue(m.fenBefore, m.fenAfter) >= 2) sacrifices++
      ;(phaseOf(m.ply, m.fenBefore) === 'endgame' ? endgameAcc : otherAcc).push(m.accuracy)
    }
  }

  const perMove = (x: number, n = moves) => (n ? x / n : 0)
  const aggression = Math.round(
    0.45 * scale(perMove(forcing), 0.22, 0.36) +
      0.2 * scale(perMove(pushes), 0.05, 0.12) +
      0.15 * scale(perMove(earlyQueen, mine.length), 0.4, 1.4) +
      0.2 * (reviewedMoves ? scale(perMove(sacrifices, reviewedMoves), 0.002, 0.02) : 50),
  )
  const tactics = goodMoves >= 30 ? scale(goodForcing / goodMoves, 0.3, 0.5) : 50
  const solidity = reviewedMoves
    ? Math.round(
        0.45 * (100 - scale(perMove(swings, reviewedMoves), 0.04, 0.12)) +
          0.35 * (100 - scale(perMove(blunders, reviewedMoves), 0.005, 0.03)) +
          0.2 * scale(castled ? castledEarly / mine.length : 0, 0.3, 0.8),
      )
    : scale(castledEarly / mine.length, 0.3, 0.8)
  const ratio = mean(speedRatios)
  const speed = Number.isNaN(ratio) ? 50 : 100 - scale(ratio, 0.5, 1.1)
  const endgame = endgameAcc.length >= 40 && otherAcc.length ? scale(mean(endgameAcc) - mean(otherAcc), -10, 5) : 50

  const traits: Traits = { aggression, tactics, solidity, speed, endgame }
  return { traits, archetype: archetypeOf(traits), games: mine.length, reviewed: reviewed.length }
}

export function archetypeOf(t: Traits): Archetype {
  if (t.endgame >= 70 && t.endgame >= t.aggression) return 'endgame'
  if (t.aggression >= 55) {
    if (t.solidity >= 55) return 'carefulAttacker'
    return t.solidity < 35 ? 'riskTaker' : 'attacker'
  }
  if (t.solidity >= 55) return t.tactics < 50 ? 'positional' : 'defender'
  return 'allRounder'
}
