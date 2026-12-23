import type { GameRecord } from '../db/db'
import type { ReviewDigest } from '../stats/digest'
import { remember } from '../lib/remember'
import { useSettings } from '../settings'
import { timeUsage, type Overview } from '../stats/compute'
import { ARCHETYPES, playstyle, type Playstyle, type Traits } from '../stats/playstyle'
import { Bars, Empty, WdlRow } from './statsUi'
import { ResultStrip, ScoreHeatmap } from './statsVisuals'

const styleOf = remember(playstyle)
const timeOf = remember(timeUsage)

const TRAIT_LABEL: Record<keyof Traits, string> = {
  aggression: 'Aggression',
  tactics: 'Tactics',
  solidity: 'Solidity',
  speed: 'Speed',
  endgame: 'Endgame',
}

const TRAIT_HELP: Record<keyof Traits, string> = {
  aggression: 'Captures, checks, sacrifices, pawn storms and early queen moves',
  tactics: 'How often your best moves are captures or checks',
  solidity: 'Few big swings or blunders, and castling early',
  speed: 'How fast you move for the time control',
  endgame: 'Endgame accuracy compared with the rest of your game',
}

/** In the order of the overview's rating-difference groups. */
const OPPONENTS = ['Much weaker', 'Weaker', 'About equal', 'Stronger', 'Much stronger']

/** How you play rather than how well: style, when, against whom, and the clock. */
export function StatsHabits({ games, analyses, o }: { games: GameRecord[]; analyses: Map<string, ReviewDigest>; o: Overview }) {
  const dark = useSettings((s) => s.uiTheme === 'dark')
  const style = styleOf(games, analyses)
  const time = timeOf(games)
  const slowest = Math.max(...time.perMove.map((b) => b.seconds), 1)
  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_3fr] lg:gap-x-12 lg:gap-y-5">
      <Style style={style} />
      {/* On desktop these are in the overview. */}
      <section className="space-y-2.5 lg:hidden">
        <h2 className="text-lg">Results</h2>
        <WdlRow label="As White" w={o.byColor.white} />
        <WdlRow label="As Black" w={o.byColor.black} />
        <div className="flex justify-between gap-3 pt-1 text-sm">
          <span className="text-muted">Latest</span>
          <ResultStrip results={o.recent} />
        </div>
      </section>
      <section>
        <h2 className="mb-3 text-lg">When you play best</h2>
        <ScoreHeatmap grid={o.byWeekdayHour} dark={dark} />
      </section>
      <div className="grid gap-6 border-t border-black/10 pt-5 lg:col-span-2 lg:grid-cols-3 lg:gap-12 dark:border-white/10">
        <section>
          <h2 className="mb-3 text-lg">Against</h2>
          <div className="space-y-2.5">
            {o.byOppDiff.map((b, i) => (
              <WdlRow key={b.label} label={OPPONENTS[i]} hint={`Their rating minus yours: ${b.label}`} w={b.wdl} />
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-lg">How you lose</h2>
          <Endings m={o.terminations.losses} />
        </section>
        <section>
          <h2 className="mb-3 text-lg">Seconds per move</h2>
          <Bars rows={time.perMove.map((b) => ({ label: b.label, share: b.seconds / slowest, value: b.n ? b.seconds.toFixed(1) : '–' }))} />
          {time.timeouts > 0 && (
            <p className="mt-3 text-sm text-muted">
              Lost on time {time.timeouts.toLocaleString()} {time.timeouts === 1 ? 'time' : 'times'}.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}

function Style({ style }: { style: Playstyle | null }) {
  if (!style)
    return (
      <section>
        <h2 className="text-lg">Your style</h2>
        <Empty>Play at least 10 games to get a style.</Empty>
      </section>
    )
  const a = ARCHETYPES[style.archetype]
  return (
    <section>
      <h2 className="text-lg">{a.name}</h2>
      <p className="mb-3 text-sm text-muted">{a.blurb}</p>
      <Bars
        rows={(Object.keys(TRAIT_LABEL) as (keyof Traits)[]).map((k) => ({
          label: TRAIT_LABEL[k],
          hint: TRAIT_HELP[k],
          share: style.traits[k] / 100,
          value: String(style.traits[k]),
        }))}
      />
      {!style.reviewed && <p className="mt-3 text-sm text-muted">Review some games to fill in tactics, solidity and endgame.</p>}
    </section>
  )
}

function Endings({ m }: { m: Map<string, number> }) {
  const entries = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const sum = [...m.values()].reduce((s, n) => s + n, 0)
  if (!sum) return <Empty>No losses here.</Empty>
  const most = entries[0][1]
  return <Bars rows={entries.map(([k, n]) => ({ label: k, hint: `${n} games`, share: n / most, value: `${((n / sum) * 100).toFixed(0)}%` }))} />
}
