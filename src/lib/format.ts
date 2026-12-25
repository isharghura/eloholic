/** Human eval string from White's point of view: "+1.3", "-0.4", "M3", "-M2". */
export function formatEval(e: { cp?: number; mate?: number } | undefined): string {
  if (!e) return ''
  if (e.mate !== undefined) {
    if (Math.abs(e.mate) < 1) return e.mate > 0 ? '1-0' : '0-1'
    return `${e.mate > 0 ? '' : '-'}M${Math.abs(e.mate)}`
  }
  const v = (e.cp ?? 0) / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 10 ? 0 : 1)}`
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

/** "Dec 21" for this year's dates, "Dec 21, 2025" for older ones. */
export function formatShortDate(ms: number, now = Date.now()): string {
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear()
  return sameYear ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : formatDate(ms)
}

/** As short as a full date gets, for narrow rows: "Dec 21", or "12/21/25" for older years. */
export function formatTinyDate(ms: number, now = Date.now()): string {
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear()
  return sameYear ? formatShortDate(ms, now) : new Date(ms).toLocaleDateString(undefined, { year: '2-digit', month: 'numeric', day: 'numeric' })
}

/** A PGN time control in words: "600" is "10 min", "180+2" is "3 | 2", "1/86400" is "1 day". */
export function formatTimeControl(tc?: string): string | undefined {
  const days = /^1\/(\d+)$/.exec(tc ?? '')
  if (days) {
    const n = Math.round(Number(days[1]) / 86400)
    return n > 0 ? `${n} ${n === 1 ? 'day' : 'days'}` : undefined
  }
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc ?? '')
  if (!m) return undefined
  const base = Number(m[1])
  const inc = Number(m[2] ?? 0)
  if (!base && !inc) return undefined
  const minutes = String(Math.round((base / 60) * 100) / 100)
  if (inc) return base % 30 ? `${base}s | ${inc}` : `${minutes} | ${inc}`
  return base < 60 ? `${base} sec` : `${minutes} min`
}

/** Clock time in the viewer's own time zone and 12/24-hour style, e.g. "11:42 PM". */
export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? '–' : `${x.toFixed(digits)}`

/** Axis date labels: days for short spans, months for long ones. */
export const dateTick = (from: number, to: number) => (d: number) =>
  new Date(d).toLocaleDateString(
    undefined,
    to - from < 2 * 86400_000
      ? { hour: 'numeric', minute: '2-digit' }
      : to - from < 90 * 86400_000
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', year: '2-digit' },
  )

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/** Round axis ticks around a range, at most five of them: 1400, 1450, 1500. */
export function niceTicks(min: number, max: number): number[] {
  const span = Math.max(max - min, 1)
  const step = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => Math.ceil(max / s) - Math.floor(min / s) <= 4) ?? Math.ceil(span / 4)
  const from = Math.floor(min / step)
  return Array.from({ length: Math.ceil(max / step) - from + 1 }, (_, i) => (from + i) * step)
}

/** "rapid" to "Rapid". */
export const capital = (s: string) => s[0].toUpperCase() + s.slice(1)
