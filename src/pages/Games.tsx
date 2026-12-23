import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GameRow } from '../components/GameRow'
import { PgnForm } from '../components/PgnForm'
import { RefreshAllButton, SyncStatus } from '../components/AccountSync'
import { isFriendGame } from '../import/owner'
import type { TimeClass } from '../db/db'
import { useDigests, useGames } from '../db/library'

const PAGE = 50

export default function Games() {
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [result, setResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [pasting, setPasting] = useState(false)
  const games = useGames()
  const analysed = useDigests()

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (games ?? []).filter(
      (g) =>
        !isFriendGame(g) &&
        (timeClass === 'all' || g.timeClass === timeClass) &&
        (result === 'all' || g.userResult === result) &&
        (!q ||
          g.white.name.toLowerCase().includes(q) ||
          g.black.name.toLowerCase().includes(q) ||
          (g.opening ?? '').toLowerCase().includes(q)),
    )
  }, [games, timeClass, result, query])

  const paste = (
    <button type="button" className="underline" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
      Paste a PGN
    </button>
  )

  if (!games) return <div className="p-8 text-muted">Loading…</div>

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-3xl">Games</h1>
        <div className="sm:order-last">
          <RefreshAllButton />
        </div>
        <div className="w-full sm:hidden" />
        <input className="input order-last w-full sm:order-none sm:w-56" placeholder="Search player or opening" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="input flex-1 sm:flex-none" value={timeClass} onChange={(e) => setTimeClass(e.target.value as TimeClass | 'all')}>
          {['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'].map((t) => (
            <option key={t} value={t}>
              {t === 'all' ? 'All time controls' : t}
            </option>
          ))}
        </select>
        <select className="input flex-1 sm:flex-none" value={result} onChange={(e) => setResult(e.target.value as typeof result)}>
          <option value="all">All results</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
          <option value="draw">Draws</option>
        </select>
      </div>
      <SyncStatus />
      {pasting && <PgnForm autoFocus />}
      {games.length === 0 ? (
        <div className="card p-10 text-center text-muted">
          No games yet.{' '}
          <Link to="/" className="text-accent underline">
            Import your games
          </Link>{' '}
          or {paste}.
        </div>
      ) : (
        <>
          <div className="flex justify-between text-sm text-muted">
            <span>{filtered.length} games</span>
            {paste}
          </div>
          <div className="card divide-y divide-black/5 dark:divide-white/5">
            {filtered.slice(0, page * PAGE).map((g) => (
              <GameRow key={g.id} game={g} analysed={analysed?.has(g.id)} />
            ))}
          </div>
          {filtered.length > page * PAGE && (
            <button className="btn-ghost w-full" onClick={() => setPage(page + 1)}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  )
}
