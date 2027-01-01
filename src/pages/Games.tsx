import { SlidersHorizontal } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GameListHeader, GameRow } from '../components/GameRow'
import { PgnForm } from '../components/PgnForm'
import { RefreshAllButton, SyncStatus } from '../components/AccountSync'
import { Select } from '../components/Select'
import { TimeSelect } from '../components/TimeIcon'
import { capital } from '../lib/format'
import { scroller } from '../lib/scroll'
import { isFriendGame } from '../import/owner'
import { useAutoSync } from '../import/useAutoSync'
import type { TimeClass } from '../db/db'
import { useDigests, useGames } from '../db/library'

const PAGE = 50

export default function Games() {
  const [timeClass, setTimeClass] = useState<TimeClass | 'all'>('all')
  const [result, setResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [pasting, setPasting] = useState(false)
  const [filtering, setFiltering] = useState(false)
  const games = useGames()
  const analysed = useDigests()
  useAutoSync()

  /** Yours only: a friend's games, imported to compare, are never listed here. */
  const own = useMemo(() => games?.filter((g) => !isFriendGame(g)), [games])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (own ?? []).filter(
      (g) =>
        (timeClass === 'all' || g.timeClass === timeClass) &&
        (result === 'all' || g.userResult === result) &&
        (!q ||
          g.white.name.toLowerCase().includes(q) ||
          g.black.name.toLowerCase().includes(q) ||
          (g.opening ?? '').toLowerCase().includes(q)),
    )
  }, [own, timeClass, result, query])

  const paste = (
    <button type="button" className="underline" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
      Paste a PGN
    </button>
  )

  /** A changed search or filter shows its results from the top. */
  const narrow = (change: () => void) => {
    change()
    setPage(1)
    scroller().scrollTop = 0
  }
  const place = `flex-1 sm:flex-none ${filtering ? '' : 'max-sm:hidden'}`

  if (!own) return <div className="p-8 text-muted">Loading…</div>

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      {/* Phones: stays put while the list scrolls. */}
      <div className="-mx-4 -mt-4 flex flex-wrap items-center gap-2 bg-bar px-4 pt-4 pb-2 max-lg:sticky max-lg:top-0 max-lg:z-10 lg:m-0 lg:p-0">
        <h1 className="mr-auto text-3xl">Games</h1>
        <div className="sm:order-last">
          <RefreshAllButton />
        </div>
        <div className="w-full sm:hidden" />
        <input
          className="input min-w-0 flex-1 sm:w-56 sm:flex-none"
          type="search"
          placeholder="Search player or opening"
          value={query}
          onChange={(e) => narrow(() => setQuery(e.target.value))}
        />
        <button
          className={`btn-ghost h-10 w-10 px-0 sm:hidden ${timeClass !== 'all' || result !== 'all' ? 'ring-2 ring-accent' : ''}`}
          aria-label="Filters"
          aria-expanded={filtering}
          onClick={() => setFiltering(!filtering)}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
        </button>
        {filtering && <div className="w-full sm:hidden" />}
        <TimeSelect timeClass={timeClass} aria-label="Time control" className={place} value={timeClass} onChange={(e) => narrow(() => setTimeClass(e.target.value as TimeClass | 'all'))}>
            {['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'].map((t) => (
              <option key={t} value={t}>
                {t === 'all' ? 'All time controls' : capital(t)}
              </option>
            ))}
        </TimeSelect>
        <Select aria-label="Result" className={place} value={result} onChange={(e) => narrow(() => setResult(e.target.value as typeof result))}>
            <option value="all">All results</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="draw">Draws</option>
        </Select>
      </div>
      <SyncStatus />
      {pasting && <PgnForm autoFocus />}
      {own.length === 0 ? (
        <div className="card p-10 text-center text-muted">
          No games yet.{' '}
          <Link to="/" className="text-accent underline">
            Import your games
          </Link>
          , {paste} or{' '}
          <Link to="/play" className="underline">
            play a bot
          </Link>
          .
        </div>
      ) : (
        <>
          <div className="flex justify-between text-sm text-muted">
            <span>{filtered.length} {filtered.length === 1 ? 'game' : 'games'}</span>
            <span className="flex gap-4">
              <Link to="/play" className="underline">
                Play a bot
              </Link>
              {paste}
            </span>
          </div>
          {filtered.length === 0 ? (
            <div className="card space-y-3 p-10 text-center text-muted">
              <p role="status">No games match your search.</p>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => narrow(() => {
                  setQuery('')
                  setTimeClass('all')
                  setResult('all')
                })}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="card divide-y divide-black/5 dark:divide-white/5">
              <GameListHeader />
              {filtered.slice(0, page * PAGE).map((g) => (
                <GameRow key={g.id} game={g} summary={analysed?.get(g.id)} />
              ))}
            </div>
          )}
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
