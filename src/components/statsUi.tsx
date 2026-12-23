import type React from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { score, total, type Wdl } from '../stats/compute'

// Small building blocks shared by the Stats and Compare pages.


/** A titled section of a stats page: a rule and a heading, not a box. */
export function Card(props: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-t border-black/10 pt-3 dark:border-white/10">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="font-semibold">{props.title}</h2>
          {props.note && <p className="text-xs text-muted">{props.note}</p>}
        </div>
        {props.action}
      </div>
      {props.children}
    </section>
  )
}

/** One headline number with a small label above and an optional line below. */
export function Figure(props: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{props.label}</div>
      <div className="font-display text-3xl font-semibold tabular-nums">{props.value}</div>
      {props.sub && <div className="mt-0.5 text-xs text-muted">{props.sub}</div>}
    </div>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-6 text-center text-sm text-muted">{children}</div>
}

export function ChartTip({ children }: { children: React.ReactNode }) {
  return <div className="rounded-md bg-stone-900 px-2 py-1 text-xs text-white shadow-lg">{children}</div>
}

export function WdlText({ w }: { w: Wdl }) {
  return (
    <span>
      {w.win}W · {w.draw}D · {w.loss}L
    </span>
  )
}

/** Stacked win/draw/loss bar; numbers are in the tooltip and beside it, not colour alone. */
export function WdlBar({ w }: { w: Wdl }) {
  const t = total(w) || 1
  return (
    <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded" title={`${w.win} wins · ${w.draw} draws · ${w.loss} losses`}>
      {w.win > 0 && <div style={{ width: `${(w.win / t) * 100}%`, background: 'var(--win)' }} />}
      {w.draw > 0 && <div style={{ width: `${(w.draw / t) * 100}%`, background: 'var(--draw)' }} />}
      {w.loss > 0 && <div style={{ width: `${(w.loss / t) * 100}%`, background: 'var(--loss)' }} />}
    </div>
  )
}

export function WdlRow({ label, w }: { label: React.ReactNode; w: Wdl }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
      <span className="truncate">{label}</span>
      <WdlBar w={w} />
      <span className="w-28 text-right text-xs tabular-nums text-muted">
        {total(w) ? `${score(w).toFixed(0)}% · ${total(w)} games` : '-'}
      </span>
    </div>
  )
}

/** How games end, as rows with bars (share of the column's games). */
export function TermList({ title, m, tone }: { title: string; m: Map<string, number>; tone: 'win' | 'loss' }) {
  const entries = [...m.entries()].sort((a, b) => b[1] - a[1])
  const sum = entries.reduce((s, [, n]) => s + n, 0) || 1
  return (
    <div>
      <div className="mb-2 text-xs font-medium text-muted">{title}</div>
      {entries.length === 0 && <div className="text-muted">-</div>}
      <div className="space-y-2">
        {entries.slice(0, 6).map(([k, n]) => (
          <div key={k} className="grid grid-cols-[1fr_auto] items-end gap-x-2" title={`${n} games (${((n / sum) * 100).toFixed(0)}%)`}>
            <span className="text-xs capitalize">{k}</span>
            <span className="text-xs tabular-nums text-muted">{((n / sum) * 100).toFixed(0)}%</span>
            <div className="col-span-2 mt-0.5 h-1 bg-black/5 dark:bg-white/5">
              <div className="h-full" style={{ width: `${(n / sum) * 100}%`, background: `var(--${tone})` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ScoreBars({ data }: { data: { label: string; w: Wdl }[] }) {
  const rows = data.map((d) => ({ label: d.label, score: total(d.w) ? score(d.w) : 0, games: total(d.w) }))
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" interval="preserveStartEnd" />
        <YAxis domain={[0, 100]} tick={{ fill: 'var(--chart-text)', fontSize: 11 }} stroke="var(--chart-grid)" />
        <Tooltip
          cursor={{ fill: 'var(--chart-grid)' }}
          content={({ active, payload }) =>
            active && payload?.[0] ? (
              <ChartTip>
                {payload[0].payload.label}: <b>{payload[0].payload.score.toFixed(0)}%</b> score in {payload[0].payload.games} games
              </ChartTip>
            ) : null
          }
        />
        <Bar dataKey="score" fill="var(--series-1)" radius={[2, 2, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  )
}
