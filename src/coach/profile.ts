import { db } from '../db/db'
import { isFriendGame } from '../import/owner'
import { accountKey, useSettings } from '../settings'
import { insights } from '../stats/insights'
import { ARCHETYPES, playstyle } from '../stats/playstyle'
import { mistakeProfile, openingStats, overview, ratingHistory, score, total } from '../stats/compute'
import { openingReport } from '../stats/openingReport'
import type { TimeClass } from '../db/db'

/** A compact picture of the student for the coach's `get_profile` tool. */
export async function coachProfile() {
  const owners = new Set(useSettings.getState().accounts.map(accountKey))
  const all = await db.games.toArray()
  const games = all.filter((g) => g.userColor && !isFriendGame(g) && (owners.size === 0 || owners.has(g.owner)))
  if (games.length === 0) return 'The student has not imported any of their own games yet.'
  const analyses = new Map((await db.analyses.toArray()).map((a) => [a.gameId, a]))
  const o = overview(games)
  const mistakes = mistakeProfile(games, analyses)
  const style = playstyle(games, analyses)
  const pct = (n: number) => `${n.toFixed(0)}%`
  const tcs = Object.entries(o.byTimeClass) as [TimeClass, NonNullable<(typeof o.byTimeClass)[TimeClass]>][]
  const openings = openingStats(games, analyses)
  const report = openingReport(games, analyses, new Map((await db.openingEvals.toArray()).map((e) => [e.line, e])))
  return {
    games: games.length,
    reviewed: mistakes.analysed,
    score: pct(score(o.all)),
    asWhite: `${pct(score(o.byColor.white))} in ${total(o.byColor.white)} games`,
    asBlack: `${pct(score(o.byColor.black))} in ${total(o.byColor.black)} games`,
    byTimeControl: Object.fromEntries(
      tcs.map(([tc, w]) => {
        const r = ratingHistory(games, tc)
        return [tc, { games: total(w), score: pct(score(w)), rating: r.at(-1)?.rating ?? null }]
      }),
    ),
    playstyle: style
      ? {
          archetype: ARCHETYPES[style.archetype].name,
          description: ARCHETYPES[style.archetype].blurb,
          traits0to100: style.traits,
        }
      : 'Needs at least 10 games',
    findings: insights(o, mistakes, games, 6).map((i) => `${i.tone === 'good' ? 'Strength' : i.tone === 'bad' ? 'Weakness' : 'Pattern'}: ${i.text}`),
    perReviewedGame:
      mistakes.analysed > 0
        ? {
            inaccuracies: +mistakes.perGame.inaccuracy.toFixed(1),
            mistakes: +mistakes.perGame.mistake.toFixed(1),
            blunders: +mistakes.perGame.blunder.toFixed(1),
            accuracyByPhase: mistakes.phaseAccuracy,
          }
        : null,
    topOpenings: openings.slice(0, 6).map((r) => `${r.name} as ${r.color}: ${r.games} games, ${pct(score(r.wdl))}`),
    openingVerdicts: report.slots.flatMap((s) =>
      s.rows.filter((r) => r.reason).map((r) => `${s.title}, ${r.name}: ${r.verdict === 'later' ? 'not the opening' : r.verdict}. ${r.reason}`),
    ),
    howGamesEnd: { wins: Object.fromEntries(o.terminations.wins), losses: Object.fromEntries(o.terminations.losses) },
  }
}
