import { useMemo } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useBatch } from '../analysis/batch'
import type { GameRecord } from '../db/db'
import type { ReviewDigest } from '../stats/digest'
import type { Phase } from '../lib/chess'
import { useDesktop } from '../lib/section'
import { dateTick, formatDate, niceTicks } from '../lib/format'
import type { MistakeProfile } from '../stats/compute'
import { ClassIcon } from './ClassIcon'
import { ChartTip, Empty } from './statsUi'
import { WorkOnList } from './WorkOn'

/** Games one press reviews. */
const REVIEW_NEXT = 20
const PLURAL = { inaccuracy: 'Inaccuracies', mistake: 'Mistakes', miss: 'Misses', blunder: 'Blunders' }

/** How often you go wrong, in which part of the game, and whether it's getting better. */
export function StatsMistakes({ games, analyses, mistakes: m }: { games: GameRecord[]; analyses: Map<string, ReviewDigest>; mistakes: MistakeProfile }) {
  const batch = useBatch()
  const desktop = useDesktop()
  const unreviewed = useMemo(() => games.filter((g) => !analyses.has(g.id)).sort((a, b) => b.date - a.date), [games, analyses])
  const phases = m.byPhase.map((p) => ({
    ...p,
    rate: p.moves ? ((p.blunders + p.mistakes) / p.moves) * 100 : 0,
    accuracy: m.phaseAccuracy[p.phase.toLowerCase() as Phase],
  }))
  const most = Math.max(...phases.map((p) => p.rate), 1)
  // One game's accuracy jumps around too much to show a trend, so it's averaged over the games before it.
  const window = m.accuracyTrend.length >= 40 ? 20 : m.accuracyTrend.length >= 15 ? 5 : 1
  const trend = useMemo(
    () =>
      m.accuracyTrend.slice(window - 1).map((g, i) => ({
        date: g.date,
        accuracy: m.accuracyTrend.slice(i, i + window).reduce((s, x) => s + x.accuracy, 0) / window,
      })),
    [m.accuracyTrend, window],
  )
  const ticks = niceTicks(Math.min(...trend.map((t) => t.accuracy)), Math.max(...trend.map((t) => t.accuracy)))

  const reviewMore =
    batch.total > 0 ? (
      <div className="flex items-center gap-3 text-sm text-muted" role="status">
        <span className="tabular-nums">
          Reviewing {batch.done} of {batch.total}
        </span>
        <button className="underline" onClick={batch.cancel}>
          Stop
        </button>
      </div>
    ) : (
      unreviewed.length > 0 && (
        <button className="btn-ghost" onClick={() => batch.enqueue(unreviewed.slice(0, REVIEW_NEXT).map((g) => g.id))}>
          Review {Math.min(REVIEW_NEXT, unreviewed.length)} more
        </button>
      )
    )

  return (
    // Phones: one screen, with the chart filling what the rest leaves.
    <div className="max-lg:flex max-lg:flex-1 max-lg:flex-col max-lg:gap-4 short:gap-2.5 lg:space-y-6">
      <div className="flex min-h-10 items-center justify-between gap-3 lg:flex-wrap">
        <p className="text-sm text-muted">
          {desktop
            ? `From ${m.analysed.toLocaleString()} reviewed ${m.analysed === 1 ? 'game' : 'games'} of ${games.length.toLocaleString()}`
            : `${m.analysed.toLocaleString()} of ${games.length.toLocaleString()} reviewed`}
        </p>
        {reviewMore}
      </div>
      {batch.error && <div className="text-sm text-[var(--ink-blunder)]">{batch.error}</div>}
      {m.analysed === 0 ? (
        <Empty>Review some games to see where you lose points.</Empty>
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-lg max-lg:mb-2 short:mb-1">In a typical game</h2>
            <dl className="grid grid-cols-4 gap-2 lg:gap-x-6">
              {(['inaccuracy', 'mistake', 'miss', 'blunder'] as const).map((c) => (
                <div key={c} className="flex items-center gap-3 max-lg:grid max-lg:grid-cols-[auto_1fr] max-lg:gap-x-1.5 max-lg:gap-y-0.5">
                  <ClassIcon cls={c} size={desktop ? 32 : 22} />
                  <div className="flex flex-col-reverse max-lg:contents">
                    <dt className="text-sm text-muted max-lg:order-last max-lg:col-span-2 max-lg:text-xs">{PLURAL[c]}</dt>
                    <dd className="font-display text-2xl leading-tight tabular-nums">{m.perGame[c].toFixed(1)}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </section>
          <div className="border-t border-black/10 pt-5 max-lg:flex max-lg:flex-1 max-lg:flex-col max-lg:gap-4 max-lg:pt-3 short:gap-2.5 short:pt-2 lg:grid lg:grid-cols-2 lg:gap-12 dark:border-white/10">
            <section>
              <h2 className="mb-3 text-lg max-lg:mb-2 short:mb-1">Where they happen</h2>
              <ul className="space-y-4 max-lg:space-y-2.5 short:space-y-1.5">
                {phases.map((p) => (
                  <li key={p.phase} title={`${p.blunders} blunders and ${p.mistakes} mistakes in ${p.moves} moves`}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm short:mb-0.5">
                      <span className="font-semibold">{p.phase}</span>
                      <span className="tabular-nums text-muted">
                        {p.rate.toFixed(1)} in 100 moves{p.accuracy != null && `, ${p.accuracy.toFixed(0)}% accuracy`}
                      </span>
                    </div>
                    <div className="h-2.5 rounded bg-[var(--chart-grid)] short:h-2">
                      <div className="h-full rounded bg-[var(--series-1)]" style={{ width: `${(p.rate / most) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              {m.lowClockBlunders > 0 && (
                <p className="mt-4 text-sm max-lg:mt-2.5 short:mt-1.5">
                  <b className="tabular-nums">{m.lowClockBlunders}</b> {m.lowClockBlunders === 1 ? 'blunder' : 'blunders'} came with under 30 seconds left.
                </p>
              )}
            </section>
            <section className="max-lg:flex max-lg:flex-1 max-lg:flex-col">
              <h2 className="mb-1 text-lg">
                Accuracy{window > 1 && <span className="font-sans text-sm font-normal text-muted"> average of {window} games</span>}
              </h2>
              <div className="relative max-lg:min-h-20 max-lg:flex-1 short:min-h-14 lg:h-56">
                <div className="absolute inset-0">
                {trend.length < 2 ? (
                  <Empty>Two reviewed games start the line.</Empty>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend} margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
                      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        type="number"
                        scale="time"
                        domain={['dataMin', 'dataMax']}
                        tickFormatter={dateTick(trend[0].date, trend[trend.length - 1].date)}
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
                              <b>{payload[0].payload.accuracy.toFixed(1)}%</b> on {formatDate(payload[0].payload.date)}
                            </ChartTip>
                          ) : null
                        }
                      />
                      <Line type="linear" dataKey="accuracy" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
                </div>
              </div>
            </section>
          </div>
          {/* A screen of its own on phones. */}
          {desktop && <WorkOnList />}
        </>
      )}
    </div>
  )
}
