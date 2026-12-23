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
    <div className="space-y-6">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          From {m.analysed.toLocaleString()} reviewed {m.analysed === 1 ? 'game' : 'games'} of {games.length.toLocaleString()}
        </p>
        {reviewMore}
      </div>
      {batch.error && <div className="text-sm text-[var(--ink-blunder)]">{batch.error}</div>}
      {m.analysed === 0 ? (
        <Empty>Review some games to see where you lose points.</Empty>
      ) : (
        <>
          <section>
            <h2 className="mb-3 text-lg">In a typical game</h2>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              {(['inaccuracy', 'mistake', 'miss', 'blunder'] as const).map((c) => (
                <div key={c} className="flex items-center gap-3">
                  <ClassIcon cls={c} size={32} />
                  <div className="flex flex-col-reverse">
                    <dt className="text-sm text-muted">{PLURAL[c]}</dt>
                    <dd className="font-display text-2xl leading-tight tabular-nums">{m.perGame[c].toFixed(1)}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </section>
          <div className="grid gap-6 border-t border-black/10 pt-5 lg:grid-cols-2 lg:gap-12 dark:border-white/10">
            <section>
              <h2 className="mb-3 text-lg">Where they happen</h2>
              <ul className="space-y-4">
                {phases.map((p) => (
                  <li key={p.phase} title={`${p.blunders} blunders and ${p.mistakes} mistakes in ${p.moves} moves`}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold">{p.phase}</span>
                      <span className="tabular-nums text-muted">
                        {p.rate.toFixed(1)} in 100 moves{p.accuracy != null && `, ${p.accuracy.toFixed(0)}% accuracy`}
                      </span>
                    </div>
                    <div className="h-2.5 rounded bg-[var(--chart-grid)]">
                      <div className="h-full rounded bg-[var(--series-1)]" style={{ width: `${(p.rate / most) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              {m.lowClockBlunders > 0 && (
                <p className="mt-4 text-sm">
                  <b className="tabular-nums">{m.lowClockBlunders}</b> {m.lowClockBlunders === 1 ? 'blunder' : 'blunders'} came with under 30 seconds left.
                </p>
              )}
            </section>
            <section>
              <h2 className="mb-1 text-lg">
                Accuracy{window > 1 && <span className="font-sans text-sm font-normal text-muted"> average of {window} games</span>}
              </h2>
              <div className="h-48 lg:h-56">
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
            </section>
          </div>
          {/* A screen of its own on phones. */}
          {desktop && <WorkOnList />}
        </>
      )}
    </div>
  )
}
