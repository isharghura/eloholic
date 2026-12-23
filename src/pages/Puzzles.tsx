import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useBatch } from '../analysis/batch'
import { PAST_PAGE, PastPuzzles } from '../components/PastPuzzles'
import { PuzzleTrainer } from '../components/PuzzleTrainer'
import { db } from '../db/db'
import { useGames } from '../db/library'
import { sectionIn, sectionLink } from '../lib/section'
import { usePuzzleFinder } from '../puzzles/find'
import { inQueue, KIND_TITLE, pastPuzzles, RUN_SIZE, type Filter, type Mode } from '../puzzles/run'
import { accountKey, useSettings } from '../settings'
import { openingStats } from '../stats/compute'

/**
 * What's being trained lives in the history entry, so the phone's back gesture leaves the
 * puzzle for this page and a reload stays on it. `inApp`: there's a page of ours to go back to.
 */
interface TrainState {
  mode?: Mode
  inApp?: boolean
}

export default function Puzzles() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { mode, inApp } = (location.state ?? {}) as TrainState
  const accounts = useSettings((s) => s.accounts)
  const rating = useSettings((s) => s.puzzleRating)
  const train = (m: Mode) => navigate('/puzzles', { state: { mode: m, inApp: true } satisfies TrainState })

  const owners = useMemo(() => new Set(accounts.map(accountKey)), [accounts])
  const games = useGames()
  const myGames = useMemo(() => (games ?? []).filter((g) => g.userColor && owners.has(g.owner)), [games, owners])
  const puzzles = useLiveQuery(() => db.puzzles.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.toArray(), [])
  const past = useMemo(() => puzzles && attempts && pastPuzzles(puzzles, attempts), [puzzles, attempts])
  /** How much of the past list is showing. Kept here, so it's the same after looking at a puzzle. */
  const [shown, setShown] = useState(PAST_PAGE)

  // Counted on every render (cheap), so puzzles found after the page opened count as ready.
  const now = Date.now()
  const all = puzzles ?? []
  const ready = (f: Filter) => all.filter((p) => inQueue(p, f, now)).length
  const counts: Counts = {
    total: all.filter((p) => p.source === 'mine').length,
    auto: ready('auto'),
    tactic: ready('tactic'),
    drill: ready('drill'),
    due: ready('due'),
  }

  // Openings to train: the most played families per colour.
  const openings = useMemo(() => openingStats(myGames.slice(0, 500), new Map()).filter((r) => r.name !== 'Unknown'), [myGames])

  // Deep links: ?opening=Sicilian%20Defense (Stats), ?train=tactic or drill (Things to work on),
  // ?train=daily (Home), ?puzzle=<id> (a repeated opening slip)
  useEffect(() => {
    const family = params.get('opening')
    const kind = params.get('train')
    const id = params.get('puzzle')
    let m: Mode | null = null
    if (family) {
      if (!games) return
      m = { kind: 'opening', family, color: openings.find((r) => r.name === family)?.color ?? 'white' }
    } else if (kind === 'daily') m = { kind: 'daily' }
    else if (id) m = { kind: 'one', id }
    else if (kind === 'tactic' || kind === 'drill') m = { kind: 'mine', filter: kind }
    if (m) navigate('/puzzles', { replace: true, state: { mode: m } satisfies TrainState })
  }, [params, games, openings, navigate])

  if (mode) {
    return (
      <PuzzleTrainer key={location.key} mode={mode} onExit={() => (inApp ? navigate(-1) : navigate('/puzzles', { replace: true, state: null }))} />
    )
  }

  if (sectionIn(location.pathname, location.search) === 'past') return <PastPuzzles past={past} shown={shown} onMore={() => setShown(shown + PAST_PAGE)} />

  return (
    <div className="mx-auto max-w-5xl space-y-3 px-4 py-3 lg:space-y-6 lg:pt-8">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-3xl">Puzzles</h1>
        <div className="text-sm text-muted">
          Rating <b className="text-lg text-stone-900 tabular-nums dark:text-stone-100">{rating}</b>
        </div>
      </div>
      {games === undefined ? null : myGames.length === 0 ? (
        <div className="max-w-xl space-y-4">
          <p className="text-lg text-muted">Puzzles are made from your own games: you get the position back and find the move you missed.</p>
          <Link to="/" className="btn-primary px-5 py-3 text-base">
            Import your games
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 wide:grid-cols-2 lg:gap-10">
          <FromMyGames counts={counts} past={past?.length ?? 0} recentIds={myGames.slice(0, 20).map((g) => g.id)} onTrain={(filter) => train({ kind: 'mine', filter })} />
          {openings.length > 0 && (
            <section>
              <h2 className="mb-1.5 text-lg">Your openings</h2>
              {/* Six on a phone, two on a short one, so the page never needs scrolling. */}
              <div className="grid grid-cols-2 gap-2 max-lg:[&>*:nth-child(n+7)]:hidden lg:grid-cols-1 max-lg:[@media(max-height:630px)]:[&>*:nth-child(n+3)]:hidden">
                {openings.slice(0, 8).map((r) => (
                  <button
                    key={`${r.color}|${r.name}`}
                    onClick={() => train({ kind: 'opening', family: r.name, color: r.color })}
                    aria-label={`${r.name} as ${r.color}`}
                    className="btn-ghost h-11 min-w-0 justify-start text-left"
                  >
                    <span
                      className={`h-3.5 w-3.5 shrink-0 rounded-sm ring-1 ${r.color === 'white' ? 'bg-white ring-black/30' : 'bg-black ring-white/40'}`}
                      aria-hidden
                    />
                    <span className="truncate">{r.name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

type Counts = Record<Filter | 'total', number>

const KINDS = ['tactic', 'drill', 'due'] as const

function FromMyGames(props: { counts: Counts; past: number; recentIds: string[]; onTrain: (filter: Filter) => void }) {
  const batch = useBatch()
  const finder = usePuzzleFinder()
  const { counts } = props
  const scan = () => usePuzzleFinder.getState().run(props.recentIds)
  const run = Math.min(counts.auto, RUN_SIZE)
  const start = 'btn-primary w-full py-3.5 text-lg font-semibold'

  let note
  if (finder.last) note = finder.last.found ? `Found ${finder.last.found} new.` : 'Nothing new in your last 20 games.'
  else if (counts.auto > 0)
    note = (
      <button className="underline" onClick={scan}>
        Look for new ones
      </button>
    )
  else note = counts.total > 0 ? "You're caught up. Solved puzzles come back later." : 'We check your last 20 games for moves that cost you.'

  return (
    <section className="space-y-3">
      {run > 0 ? (
        <button className={start} onClick={() => props.onTrain('auto')}>
          Start {run} {run === 1 ? 'puzzle' : 'puzzles'}
        </button>
      ) : (
        !finder.running && (
          <button className={start} onClick={scan}>
            {counts.total === 0 ? 'Make puzzles from my games' : 'Look for new puzzles'}
          </button>
        )
      )}
      {finder.running ? (
        <div className="space-y-1.5 text-sm text-muted">
          <div className="flex justify-between">
            <span>
              {batch.total > 0 ? 'Reviewing your games' : 'Checking positions'}
              {finder.found > 0 && ` · ${finder.found} found`}
            </span>
            <span className="tabular-nums">
              {finder.done} of {finder.total}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full bg-accent transition-all" style={{ width: `${(finder.done / Math.max(1, finder.total)) * 100}%` }} />
          </div>
        </div>
      ) : (
        <div className="text-sm text-muted">{note}</div>
      )}
      {(counts.total > 0 || props.past > 0) && (
        <ul className="card divide-y divide-black/5 dark:divide-white/5">
          {counts.total > 0 && KINDS.map((k) => (
            <li key={k}>
              <button
                disabled={counts[k] === 0}
                onClick={() => props.onTrain(k)}
                className="flex h-12 w-full items-center justify-between gap-3 px-4 text-left font-medium max-lg:h-11 short:h-10 enabled:hover:bg-black/5 disabled:text-muted dark:enabled:hover:bg-white/5"
              >
                {KIND_TITLE[k]}
                <span className="tabular-nums text-muted">{counts[k]}</span>
              </button>
            </li>
          ))}
          {props.past > 0 && (
            <li>
              <Link
                to={sectionLink('/puzzles', 'past')}
                state={{ listed: true }}
                className="flex h-12 items-center justify-between gap-3 px-4 font-medium max-lg:h-11 short:h-10 hover:bg-black/5 dark:hover:bg-white/5"
              >
                Past puzzles
                <span className="tabular-nums text-muted">{props.past}</span>
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
