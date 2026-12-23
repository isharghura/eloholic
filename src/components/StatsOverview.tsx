import { useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { GameRecord, TimeClass } from '../db/db'
import { dateTick, formatDate, niceTicks } from '../lib/format'
import { ratingHistory, score, total, type MistakeProfile, type Overview, type Wdl } from '../stats/compute'
import { TIME_CLASSES } from '../stats/filters'
import { insights } from '../stats/insights'
import { ChartTip, Empty, WdlBar, WdlRow } from './statsUi'
import { ResultStrip } from './statsVisuals'
import { YourWeek } from './YourWeek'

/** Games back that "lately" means for the rating. */
const LATELY = 30

/** Where your rating is going, how games end up, and the two things most worth knowing. */
export function StatsOverview(props: { games: GameRecord[]; o: Overview; mistakes: MistakeProfile; timeClass: TimeClass | 'all' }) {
  const { games, o, mistakes, timeClass } = props
  const found = useMemo(() => insights(o, mistakes, games, 2), [o, mistakes, games])
  const played = TIME_CLASSES.filter((t) => o.byTimeClass[t])
  const mostPlayed = (Object.entries(o.byTimeClass) as [TimeClass, Wdl][]).sort((a, b) => total(b[1]) - total(a[1]))[0]?.[0] ?? 'blitz'
  const [picked, setPicked] = useState<TimeClass | null>(null)
  const tc = timeClass !== 'all' ? timeClass : picked && played.includes(picked) ? picked : mostPlayed
  const ratings = useMemo(() => ratingHistory(games, tc), [games, tc])
  const ticks = useMemo(() => niceTicks(Math.min(...ratings.map((r) => r.rating)), Math.max(...ratings.map((r) => r.rating))), [ratings])
  const now = ratings.at(-1)?.rating
  const delta = now === undefined ? 0 : now - ratings[Math.max(0, ratings.length - 1 - LATELY)].rating

  return (
    <div className="space-y-5">
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr] lg:gap-12">
        <section>
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className="text-sm text-muted">
                <span className="capitalize">{tc}</span> rating
              </h2>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-4xl tabular-nums">{now ?? '–'}</span>
                {ratings.length > LATELY && delta !== 0 && (
                  <span className={`text-sm font-semibold tabular-nums ${delta > 0 ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>
                    {delta > 0 ? '+' : '−'}
                    {Math.abs(delta)} in {LATELY} games
                  </span>
                )}
              </div>
            </div>
            {timeClass === 'all' && played.length > 1 && (
              <select className="input capitalize" aria-label="Rating for" value={tc} onChange={(e) => setPicked(e.target.value as TimeClass)}>
                {played.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="mt-2 h-44 lg:h-64">
            {ratings.length < 2 ? (
              <Empty>Not enough rated {tc} games.</Empty>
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
        </section>

        <div className="space-y-6">
          <section>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 className="text-lg tabular-nums">{total(o.all).toLocaleString()} games</h2>
              <span className="text-sm text-muted">{score(o.all).toFixed(0)}% score</span>
            </div>
            <WdlBar w={o.all} tall />
            <div className="mt-1.5 flex justify-between text-sm tabular-nums">
              <span>{o.all.win.toLocaleString()} won</span>
              <span className="text-muted">{o.all.draw.toLocaleString()} drawn</span>
              <span>{o.all.loss.toLocaleString()} lost</span>
            </div>
            <div className="mt-4 space-y-2.5">
              <WdlRow label="As White" w={o.byColor.white} />
              <WdlRow label="As Black" w={o.byColor.black} />
            </div>
            <div className="mt-4 flex justify-between gap-3 text-sm">
              <span className="text-muted">Latest results</span>
              <ResultStrip results={o.recent} />
            </div>
          </section>
          {found.length > 0 && (
            <section className="border-t border-black/10 pt-4 dark:border-white/10">
              <h2 className="mb-2 text-lg">Worth knowing</h2>
              <ul className="space-y-2">
                {found.map((i) => (
                  <li key={i.id}>{i.text}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
      <YourWeek />
    </div>
  )
}
