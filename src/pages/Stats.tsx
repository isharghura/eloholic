import { useLiveQuery } from 'dexie-react-hooks'
import { SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { StatsHabits } from '../components/StatsHabits'
import { StatsMistakes } from '../components/StatsMistakes'
import { StatsOpenings } from '../components/StatsOpenings'
import { StatsOverview } from '../components/StatsOverview'
import { db, type TimeClass } from '../db/db'
import { isFriendGame } from '../import/owner'
import { accountKey, useSettings } from '../settings'
import { mistakeProfile, overview } from '../stats/compute'
import { RANGES, TIME_CLASSES } from '../stats/filters'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'openings', label: 'Openings' },
  { id: 'mistakes', label: 'Mistakes' },
  { id: 'habits', label: 'Habits' },
] as const

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

export default function Stats() {
  const accounts = useSettings((s) => s.accounts)
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview'
  const [account, setAccount] = useState('all')
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [range, setRange] = useState('all')
  const [ratedOnly, setRatedOnly] = useState(false)
  const [filtering, setFiltering] = useState(false)

  const allGames = useLiveQuery(() => db.games.toArray(), [])
  const analysesList = useLiveQuery(() => db.analyses.toArray(), [])
  const analyses = useMemo(() => new Map((analysesList ?? []).map((a) => [a.gameId, a])), [analysesList])

  const games = useMemo(() => {
    const owners = new Set(accounts.map(accountKey))
    const days = RANGES.find((r) => r.id === range)!.days
    const since = Number.isFinite(days) ? Date.now() - days * 86400_000 : 0
    return (allGames ?? []).filter(
      (g) =>
        g.userColor &&
        !isFriendGame(g) &&
        (account === 'all' ? owners.has(g.owner) || owners.size === 0 : g.owner === account) &&
        (timeClass === 'all' || g.timeClass === timeClass) &&
        g.date >= since &&
        (!ratedOnly || g.rated),
    )
  }, [allGames, accounts, account, timeClass, range, ratedOnly])
  const o = useMemo(() => overview(games), [games])
  const mistakes = useMemo(() => mistakeProfile(games, analyses), [games, analyses])

  if (!allGames) return <div className="p-8 text-muted">Loading…</div>
  if (games.length === 0 && allGames.length === 0)
    return (
      <div className="mx-auto max-w-xl space-y-4 p-4 lg:pt-8">
        <h1 className="text-3xl">Stats</h1>
        <p className="text-lg text-muted">Your rating, openings and mistakes, worked out from your own games.</p>
        <Link to="/" className="btn-primary px-5 py-3 text-base">
          Import your games
        </Link>
      </div>
    )

  // What's being shown, on the button itself.
  const active = [
    account !== 'all' && accounts.find((a) => accountKey(a) === account)?.username,
    timeClass !== 'all' && capital(timeClass),
    range !== 'all' && RANGES.find((r) => r.id === range)!.label,
    ratedOnly && 'Rated',
  ].filter(Boolean)

  return (
    <div className="mx-auto max-w-5xl space-y-4 px-4 py-3 lg:pt-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-3xl">Stats</h1>
        <button className="btn-ghost min-w-0" onClick={() => setFiltering(!filtering)} aria-expanded={filtering}>
          <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden />
          <span className="truncate">{active.length ? active.join(', ') : 'All games'}</span>
        </button>
      </div>
      {filtering && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          {accounts.length > 1 && (
            <select className="input" aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="all">All accounts</option>
              {accounts.map((a) => (
                <option key={accountKey(a)} value={accountKey(a)}>
                  {a.username} ({a.platform === 'chesscom' ? 'chess.com' : 'lichess'})
                </option>
              ))}
            </select>
          )}
          <select className="input" aria-label="Time control" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass | 'all')}>
            <option value="all">All time controls</option>
            {TIME_CLASSES.map((t) => (
              <option key={t} value={t}>
                {capital(t)}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Dates" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={ratedOnly} onChange={(e) => setRatedOnly(e.target.checked)} /> Rated only
          </label>
          <Link to="/compare" className="ml-auto text-sm underline">
            Compare with a friend
          </Link>
        </div>
      )}
      <div role="tablist" className="flex border-b border-black/10 lg:gap-6 dark:border-white/10">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams(t.id === 'overview' ? {} : { tab: t.id }, { replace: true })}
            className={`-mb-px h-11 flex-1 border-b-2 text-sm font-semibold lg:flex-none lg:text-base ${tab === t.id ? 'border-accent' : 'border-transparent text-muted hover:text-stone-900 dark:hover:text-stone-100'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {games.length === 0 ? (
        <div className="py-10 text-center text-muted">No games match these filters.</div>
      ) : tab === 'overview' ? (
        <StatsOverview games={games} o={o} mistakes={mistakes} timeClass={timeClass} />
      ) : tab === 'openings' ? (
        <StatsOpenings games={games} analyses={analyses} />
      ) : tab === 'mistakes' ? (
        <StatsMistakes games={games} analyses={analyses} mistakes={mistakes} />
      ) : (
        <StatsHabits games={games} analyses={analyses} o={o} />
      )}
    </div>
  )
}
