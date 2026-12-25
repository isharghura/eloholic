import type { TimeClass } from '../db/db'

/** Date ranges and time controls offered by the Stats and Compare filters, longest range first. */
export const RANGES = [
  { id: 'all', label: 'All time', days: Infinity },
  { id: '365', label: '1 year', days: 365 },
  { id: '90', label: '90 days', days: 90 },
  { id: '30', label: '30 days', days: 30 },
]

const DAY = 86400_000

/** When a date range begins; `today` is in days since 1970. */
export function rangeStart(id: string, today: number): number {
  const { days } = RANGES.find((r) => r.id === id)!
  return Number.isFinite(days) ? (today + 1 - days) * DAY : 0
}

/** The range Stats opens on: the last 30 days, or the shortest one that has your newest game. */
export function openingRange(newest: number | undefined, today: number): string {
  if (newest === undefined) return '30'
  return RANGES.findLast((r) => newest >= rangeStart(r.id, today))!.id
}

export const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily']
