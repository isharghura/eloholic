import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { GameRecord, TimeClass } from '../db/db'
import { useDesktop } from '../lib/section'
import { dateTick, formatDate, niceTicks } from '../lib/format'
import { accountKey, useSettings } from '../settings'
import { accountName, mainRating, ratingChange, ratingLines, ratingTitle, score, total, type MistakeProfile, type Overview, type RatingLine } from '../stats/compute'
import { TIME_CLASSES } from '../stats/filters'
import { insights } from '../stats/insights'
import { ChartTip, Empty, WdlBar, WdlRow } from './statsUi'
import { ResultStrip } from './statsVisuals'
import { TimeIcon, TimeSelect } from './TimeIcon'
import { YourWeek } from './YourWeek'

const idOf = (l: RatingLine) => `${l.owner}|${l.timeClass}`
const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

/** Where your rating is going, how games end up, and the two things most worth knowing. On phones the first two, with the chart filling what's left of the screen. */
export function StatsOverview(props: { games: GameRecord[]; o: Overview; mistakes: MistakeProfile; timeClass: TimeClass | 'all' }) {
  const { games, o, mistakes, timeClass } = props
  const accounts = useSettings((s) => s.accounts)
  const lines = useMemo(() => ratingLines(games), [games])
  const [picked, setPicked] = useState<string | null>(null)
  const line = lines.find((l) => idOf(l) === picked) ?? mainRating(lines)
  const ratings = line?.history ?? []
  const ticks = niceTicks(Math.min(...ratings.map((r) => r.rating)), Math.max(...ratings.map((r) => r.rating)))
  const now = ratings.at(-1)?.rating
  const change = ratingChange(ratings)

  // Say whose rating it is only when you have more than one account.
  const owners = [...new Set([...accounts.map(accountKey), ...lines.map((l) => l.owner)])]
  const nameOf = (l: RatingLine) => (owners.length > 1 && `${accountName(l.owner, owners)} ${l.timeClass}`.trim()) || l.timeClass
  const name = line ? nameOf(line) : timeClass === 'all' ? '' : timeClass
  const options = [...lines].sort(
    (a, b) => owners.indexOf(a.owner) - owners.indexOf(b.owner) || TIME_CLASSES.indexOf(a.timeClass) - TIME_CLASSES.indexOf(b.timeClass),
  )

  const desktop = useDesktop()
  const choice = lines.length > 1

  return (
    <div className="max-lg:flex max-lg:flex-1 max-lg:flex-col lg:space-y-5">
      <div className="gap-6 max-lg:flex max-lg:flex-1 max-lg:flex-col max-lg:gap-3 lg:grid lg:grid-cols-[3fr_2fr] lg:gap-12">
        <section className="max-lg:flex max-lg:flex-1 max-lg:flex-col">
          <div className="flex items-end justify-between gap-3">
            <div>
              {/* On phones the picker beside it already says which rating this is. */}
              <h2 className={`flex items-center gap-1.5 text-sm text-muted ${choice ? 'max-lg:sr-only' : ''}`}>
                {!choice && line && <TimeIcon timeClass={line.timeClass} className="h-4 w-4 shrink-0" />}
                {line ? ratingTitle(line, owners) : name ? `${capital(name)} rating` : 'Rating'}
              </h2>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-4xl tabular-nums">{now ?? '–'}</span>
                {change && change.by !== 0 && (
                  <span className={`text-sm font-semibold tabular-nums ${change.by > 0 ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>
                    {change.by > 0 ? '+' : '−'}
                    {Math.abs(change.by)}
                    {/* No room for this beside the picker on phones. */}
                    <span className={choice ? 'max-lg:sr-only' : ''}>
                      {' '}
                      in {change.games} {change.games === 1 ? 'game' : 'games'}
                    </span>
                  </span>
                )}
              </div>
            </div>
            {choice && (
              <TimeSelect timeClass={line!.timeClass} aria-label="Rating" value={idOf(line!)} onChange={(e) => setPicked(e.target.value)}>
                {options.map((l) => (
                  <option key={idOf(l)} value={idOf(l)}>
                    {owners.length > 1 ? nameOf(l) : capital(l.timeClass)}
                  </option>
                ))}
              </TimeSelect>
            )}
          </div>
          <div className="relative mt-2 max-lg:min-h-16 max-lg:flex-1 short:min-h-14 lg:h-64">
            <div className="absolute inset-0">
            {ratings.length < 2 ? (
              <Empty>Not enough rated {name && `${name} `}games.</Empty>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={ratings} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    tickFormatter={dateTick(ratings[0].date, ratings[ratings.length - 1].date)}
                    tick={{ fill: 'var(--chart-text)', fontSize: 12 }}
                    stroke="var(--chart-grid)"
                    minTickGap={48}
                  />
                  <YAxis
                    domain={[ticks[0], ticks[ticks.length - 1]]}
                    ticks={ticks}
                    tick={{ fill: 'var(--chart-text)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip
                    content={({ active, payload }) =>
                      active && payload?.[0] ? (
                        <ChartTip>
                          <b>{payload[0].payload.rating}</b> on {formatDate(payload[0].payload.date)}
                        </ChartTip>
                      ) : null
                    }
                  />
                  <Area type="linear" dataKey="rating" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.06} dot={false} activeDot={{ r: 4 }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
            </div>
          </div>
        </section>

        <div className="space-y-6">
          <section>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 className="text-lg tabular-nums">{total(o.all).toLocaleString()} games</h2>
              <span className="text-sm text-muted">{score(o.all).toFixed(0)}% score</span>
            </div>
            <WdlBar w={o.all} tall />
            <div className="mt-1.5 flex justify-between text-sm tabular-nums short:hidden">
              <span>{o.all.win.toLocaleString()} won</span>
              <span className="text-muted">{o.all.draw.toLocaleString()} drawn</span>
              <span>{o.all.loss.toLocaleString()} lost</span>
            </div>
            <div className="mt-4 hidden space-y-2.5 lg:block">
              <WdlRow label="As White" w={o.byColor.white} />
              <WdlRow label="As Black" w={o.byColor.black} />
            </div>
            <div className="mt-4 hidden justify-between gap-3 text-sm lg:flex">
              <span className="text-muted">Latest results</span>
              <ResultStrip results={o.recent} />
            </div>
          </section>
          {desktop && <WorthKnowing games={games} o={o} mistakes={mistakes} />}
        </div>
      </div>
      {desktop && <YourWeek />}
    </div>
  )
}

/** The two findings that stand out most in these games. */
export function WorthKnowing({ games, o, mistakes }: { games: GameRecord[]; o: Overview; mistakes: MistakeProfile }) {
  const found = useMemo(() => insights(o, mistakes, games, 2), [o, mistakes, games])
  if (found.length === 0) return null
  return (
    <section className="border-t border-black/10 pt-4 dark:border-white/10">
      <h2 className="mb-2 text-lg">Worth knowing</h2>
      <ul className="space-y-2">
        {found.map((i) => (
          <li key={i.id}>{i.text}</li>
        ))}
      </ul>
    </section>
  )
}
