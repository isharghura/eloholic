import type React from 'react'
import { score, total, type Wdl } from '../stats/compute'

// Small building blocks shared by the Stats and Compare pages.


/** A titled section of a stats page: a rule and a heading, not a box. */
export function Card(props: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="border-t border-black/10 pt-3 dark:border-white/10">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h2 className="text-lg">{props.title}</h2>
          {props.note && <p className="text-xs text-muted">{props.note}</p>}
        </div>
        {props.action}
      </div>
      {props.children}
    </section>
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
export function WdlBar({ w, tall }: { w: Wdl; tall?: boolean }) {
  const t = total(w) || 1
  return (
    <div className={`flex w-full gap-[2px] ${tall ? 'h-4' : 'h-2.5'} overflow-hidden rounded`} title={`${w.win} wins · ${w.draw} draws · ${w.loss} losses`}>
      {w.win > 0 && <div style={{ width: `${(w.win / t) * 100}%`, background: 'var(--win)' }} />}
      {w.draw > 0 && <div style={{ width: `${(w.draw / t) * 100}%`, background: 'var(--draw)' }} />}
      {w.loss > 0 && <div style={{ width: `${(w.loss / t) * 100}%`, background: 'var(--loss)' }} />}
    </div>
  )
}

export function WdlRow({ label, hint, w }: { label: React.ReactNode; hint?: string; w: Wdl }) {
  return (
    <div className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm" title={hint}>
      <span className="truncate">{label}</span>
      <WdlBar w={w} />
      <span className="w-20 text-right tabular-nums text-muted">{total(w) ? `${score(w).toFixed(0)}% of ${total(w)}` : '–'}</span>
    </div>
  )
}

/** Labelled bars with their figures: one measure across a few rows. `share` is the bar's length, 0 to 1. */
export function Bars({ rows }: { rows: { label: string; hint?: string; share: number; value: string }[] }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm" title={r.hint}>
          <span className="truncate first-letter:uppercase">{r.label}</span>
          <span className="h-2.5 rounded bg-[var(--chart-grid)]">
            <span className="block h-full rounded bg-[var(--series-1)]" style={{ width: `${r.share * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-muted">{r.value}</span>
        </li>
      ))}
    </ul>
  )
}
