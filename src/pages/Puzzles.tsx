import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useBatch } from '../analysis/batch'
import { db, type PuzzleRecord } from '../db/db'
import { PuzzleSolver } from '../components/PuzzleSolver'
import { usePuzzleFinder } from '../puzzles/find'
import { dailyPuzzle, dailyStreak, loadLog, markDailyDone, todayEntry } from '../puzzles/daily'
import { fetchOpeningPuzzle } from '../puzzles/lichessPuzzles'
import { accountKey, useSettings } from '../settings'
import { openingStats } from '../stats/compute'
import { LoadingQuip } from '../components/LoadingQuip'
import { track } from '../lib/analytics'

/** auto = everything ready, reviews first; the others are one kind each. */
type Filter = 'auto' | 'tactic' | 'drill' | 'due'
type Mode = { kind: 'mine'; filter: Filter } | { kind: 'opening'; family: string; color: 'white' | 'black' } | { kind: 'daily' } | { kind: 'one'; id: string }

/** Next review date after an attempt (simple spaced repetition). */
function schedule(p: PuzzleRecord, success: boolean): Pick<PuzzleRecord, 'due' | 'streak' | 'lastAttempt'> {
  const day = 86400_000
  const now = Date.now()
  if (!success) return { due: now + day, streak: 0, lastAttempt: now }
  const intervals = [3, 7, 21, 60, 180]
  const streak = p.streak + 1
  return { due: now + intervals[Math.min(streak - 1, intervals.length - 1)] * day, streak, lastAttempt: now }
}

/** In the review queue: attempted before and due again. */
const isDueReview = (p: PuzzleRecord, now: number) => p.lastAttempt !== undefined && p.due <= now

/** Whether a puzzle is ready to play now in a given queue. */
function inQueue(p: PuzzleRecord, filter: Filter, now: number) {
  if (filter === 'due') return isDueReview(p, now)
  if (filter === 'auto') return isDueReview(p, now) || (p.source === 'mine' && p.due <= now)
  return p.source === 'mine' && p.kind === filter && p.due <= now
}

/** Order for "Start training": reviews that are due, then your mistakes, then opening slips; newest first in each. */
const priority = (p: PuzzleRecord, now: number) => (isDueReview(p, now) ? 0 : p.kind === 'tactic' ? 1 : 2)

/** Elo-style update of the local puzzle rating against a rated puzzle. */
function updateRating(puzzleRating: number, success: boolean) {
  const { puzzleRating: r, puzzleGames: n, set } = useSettings.getState()
  const k = n < 20 ? 48 : 24
  const expected = 1 / (1 + 10 ** ((puzzleRating - r) / 400))
  set({ puzzleRating: Math.round(r + k * ((success ? 1 : 0) - expected)), puzzleGames: n + 1 })
}

export default function Puzzles() {
  const [params, setParams] = useSearchParams()
  const accounts = useSettings((s) => s.accounts)
  const rating = useSettings((s) => s.puzzleRating)
  const [mode, setMode] = useState<Mode | null>(null)

  const owners = useMemo(() => new Set(accounts.map(accountKey)), [accounts])
  const games = useLiveQuery(() => db.games.orderBy('date').reverse().toArray(), [])
  const myGames = useMemo(() => (games ?? []).filter((g) => g.userColor && owners.has(g.owner)), [games, owners])
  const puzzles = useLiveQuery(() => db.puzzles.toArray(), [])
  const attempts = useLiveQuery(() => db.puzzleAttempts.count(), [])

  // Counted on every render (cheap), so puzzles found after the page opened count as ready.
  const now = Date.now()
  const all = puzzles ?? []
  const counts = {
    total: all.filter((p) => p.source === 'mine').length,
    ready: all.filter((p) => inQueue(p, 'auto', now)).length,
    tactic: all.filter((p) => inQueue(p, 'tactic', now)).length,
    drill: all.filter((p) => inQueue(p, 'drill', now)).length,
    due: all.filter((p) => inQueue(p, 'due', now)).length,
  }

  // Openings to train: most played families per colour, plus the most recent ones.
  const openingChoices = useMemo(() => {
    const rows = openingStats(myGames.slice(0, 500), new Map()).filter((r) => r.name !== 'Unknown')
    const top = rows.slice(0, 8)
    const recent = [...rows].sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 4)
    const seen = new Set<string>()
    return [...top, ...recent].filter((r) => {
      const k = `${r.color}|${r.name}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
  }, [myGames])

  // Deep link from the stats page: /puzzles?opening=Sicilian%20Defense
  useEffect(() => {
    const family = params.get('opening')
    if (!family || !games) return
    const row = openingChoices.find((r) => r.name === family)
    setMode({ kind: 'opening', family, color: row?.color ?? 'white' })
    setParams({}, { replace: true })
  }, [params, games, openingChoices, setParams])

  // Deep links: /puzzles?train=tactic or ?train=drill (Things to work on), ?train=daily (Home), ?puzzle=<id> (a repeated opening slip)
  useEffect(() => {
    const train = params.get('train')
    if (train === 'daily') setMode({ kind: 'daily' })
    else if (params.get('puzzle')) setMode({ kind: 'one', id: params.get('puzzle')! })
    else if (train === 'tactic' || train === 'drill') setMode({ kind: 'mine', filter: train })
    else return
    setParams({}, { replace: true })
  }, [params, setParams])

  if (mode) return <Trainer mode={mode} onExit={() => setMode(null)} />

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-semibold">Puzzles</h1>
        <p className="text-stone-500">Replay the moments you went wrong in your own games, until you get them right.</p>
        <p className="text-sm text-stone-500">
          Puzzle rating <b className="text-stone-900 tabular-nums dark:text-stone-100">{rating}</b> · {attempts ?? 0} tried ·{' '}
          {counts.due} due today
        </p>
      </div>

      <FromMyGames
        counts={counts}
        myGamesCount={myGames.length}
        recentIds={myGames.slice(0, 20).map((g) => g.id)}
        onTrain={(filter) => setMode({ kind: 'mine', filter })}
      />

      <section className="card space-y-3 p-5">
        <div>
          <h2 className="font-display text-lg font-semibold">Practise your openings</h2>
          <p className="text-sm text-stone-500">
            Puzzles from lichess's public puzzle database, in the openings you play. These come from other people's games, not yours.
          </p>
        </div>
        {openingChoices.length === 0 ? (
          <div className="text-sm text-stone-500">
            <Link to="/" className="text-accent underline">
              Import your games
            </Link>{' '}
            to get opening puzzles.
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {openingChoices.map((r) => (
              <button
                key={`${r.color}|${r.name}`}
                onClick={() => setMode({ kind: 'opening', family: r.name, color: r.color })}
                className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-left ring-1 ring-black/10 hover:bg-black/5 dark:ring-white/10 dark:hover:bg-white/5"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-3 w-3 shrink-0 rounded-sm ring-1 ring-black/30 ${r.color === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
                  <span className="truncate text-sm font-medium">{r.name}</span>
                </span>
                <span className="shrink-0 text-xs text-stone-500">as {r.color} · {r.games} {r.games === 1 ? 'game' : 'games'}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

type Counts = { total: number; ready: number; tactic: number; drill: number; due: number }

const KINDS: { filter: Exclude<Filter, 'auto'>; title: string; note: string }[] = [
  { filter: 'tactic', title: 'Your mistakes', note: 'Blunders and missed wins. Find the move you should have played.' },
  { filter: 'drill', title: 'Opening slips', note: 'Where you left the best line early on. Play the stronger opening move.' },
  { filter: 'due', title: 'Due again today', note: 'Puzzles you missed before, back for another try.' },
]

function FromMyGames(props: { counts: Counts; myGamesCount: number; recentIds: string[]; onTrain: (filter: Filter) => void }) {
  const batch = useBatch()
  const finder = usePuzzleFinder()
  const { counts } = props
  const scan = () => usePuzzleFinder.getState().run(props.recentIds)

  return (
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="font-display text-lg font-semibold">Train on your mistakes</h2>
        <ol className="mt-2 list-inside list-decimal space-y-0.5 text-sm text-stone-500">
          <li>We check your last 20 games with Stockfish for moves that cost you.</li>
          <li>You get the position back and find the better move.</li>
          <li>Miss it and it comes back tomorrow. Solve it and it comes back less often.</li>
        </ol>
      </div>

      {props.myGamesCount === 0 ? (
        <div className="rounded-lg bg-black/5 p-4 text-sm dark:bg-white/5">
          No games yet.{' '}
          <Link to="/" className="text-accent underline">
            Import your games
          </Link>{' '}
          and puzzles are made from them automatically.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          {counts.ready > 0 && (
            <button className="btn-primary px-5 py-2.5 text-base" onClick={() => props.onTrain('auto')}>
              Start training · {counts.ready} {counts.ready === 1 ? 'puzzle' : 'puzzles'}
            </button>
          )}
          {!finder.running && (
            <button className={counts.ready > 0 ? 'btn-ghost' : 'btn-primary px-5 py-2.5 text-base'} onClick={scan}>
              {counts.total === 0 ? 'Make puzzles from my last 20 games' : 'Look for new ones'}
            </button>
          )}
          {!finder.running && counts.ready === 0 && (
            <span className="text-sm text-stone-500">
              {counts.total === 0 ? 'No puzzles yet.' : "You're all caught up. Puzzles you've solved come back later."}
            </span>
          )}
        </div>
      )}

      {finder.running && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-sm text-stone-500">
            <span>
              {batch.total > 0 ? `Reviewing games ${batch.done}/${batch.total}` : 'Checking candidate positions'}
              {finder.found > 0 && ` · ${finder.found} new puzzles so far`}
            </span>
            <span className="tabular-nums">
              {finder.done}/{finder.total} games
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div className="h-full bg-accent transition-all" style={{ width: `${(finder.done / Math.max(1, finder.total)) * 100}%` }} />
          </div>
          <LoadingQuip />
        </div>
      )}
      {!finder.running && finder.last && (
        <div className="text-sm">{finder.last.found ? `Found ${finder.last.found} new puzzles.` : 'No new puzzles in those games. Nice!'}</div>
      )}

      {counts.total > 0 && (
        <div>
          <div className="mb-1 text-sm font-medium">Or practise one kind</div>
          <ul className="divide-y divide-black/5 dark:divide-white/5">
            {KINDS.map((k) => (
              <li key={k.filter}>
                <button
                  disabled={counts[k.filter] === 0}
                  onClick={() => props.onTrain(k.filter)}
                  className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2.5 text-left enabled:hover:bg-black/5 disabled:opacity-50 dark:enabled:hover:bg-white/5"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{k.title}</span>
                    <span className="block text-xs text-stone-500">{k.note}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums text-stone-500">{counts[k.filter] || 'none'}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Trainer({ mode, onExit }: { mode: Mode; onExit: () => void }) {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)
  const [seen] = useState(() => new Set<string>())
  const [game, setGame] = useState<{ white: string; black: string } | null>(null)

  const next = async () => {
    setError(null)
    setPuzzle(null)
    try {
      if (mode.kind === 'opening') {
        setPuzzle(await fetchOpeningPuzzle(mode.family, mode.color))
        return
      }
      if (mode.kind === 'daily') {
        if (count > 0 || todayEntry()?.done) {
          const streak = dailyStreak(loadLog())
          setError(`That's today's puzzle done${streak > 1 ? `: ${streak} days in a row` : ''}. A new one tomorrow.`)
          return
        }
        setPuzzle(await dailyPuzzle())
        return
      }
      if (mode.kind === 'one') {
        const p = count > 0 ? undefined : await db.puzzles.get(mode.id)
        if (p) setPuzzle(p)
        else setError(count > 0 ? "Done. It'll come back in your puzzles so it sticks." : 'That puzzle is gone.')
        return
      }
      const now = Date.now()
      const all = await db.puzzles.toArray()
      const pool = all
        .filter((p) => !seen.has(p.id) && inQueue(p, mode.filter, now))
        .sort((a, b) => priority(a, now) - priority(b, now) || b.createdAt - a.createdAt)
      const p = pool[0]
      if (!p) {
        setError(count ? 'All done for now. Come back later for reviews.' : 'No puzzles here yet.')
        return
      }
      seen.add(p.id)
      setPuzzle(p)
      if (p.gameId && !p.gameId.startsWith('http')) {
        const g = await db.games.get(p.gameId)
        setGame(g ? { white: g.white.name, black: g.black.name } : null)
      } else setGame(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  useEffect(() => {
    next()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onResult = async (success: boolean) => {
    if (!puzzle) return
    setCount((c) => c + 1)
    await db.puzzleAttempts.add({ puzzleId: puzzle.id, at: Date.now(), success })
    if (mode.kind === 'daily') markDailyDone(puzzle.id, success)
    track('puzzle_attempted', { success, source: puzzle.source, kind: puzzle.kind })
    if (puzzle.rating) updateRating(puzzle.rating, success)
    if (puzzle.source === 'mine') {
      await db.puzzles.update(puzzle.id, schedule(puzzle, success))
    } else if (!success) {
      // Missed opening puzzles go into the review queue.
      await db.puzzles.put({ ...puzzle, ...schedule(puzzle, false) })
    } else if (await db.puzzles.get(puzzle.id)) {
      await db.puzzles.update(puzzle.id, schedule(puzzle, true))
    }
  }

  const title =
    mode.kind === 'daily'
      ? 'Daily puzzle'
      : mode.kind === 'opening'
      ? `${mode.family} · as ${mode.color}`
      : mode.kind === 'one'
      ? 'Opening slip'
      : mode.filter === 'auto'
        ? 'Your puzzles'
        : KINDS.find((k) => k.filter === mode.filter)!.title

  return (
    <div className="mx-auto max-w-[1300px] space-y-3 px-1.5 py-3 sm:p-3 lg:p-5">
      <div className="flex items-center gap-3">
        <button className="btn-ghost" onClick={onExit}>
          ← Puzzles
        </button>
        <h1 className="font-semibold">{title}</h1>
        <span className="text-sm text-stone-500">{count} done</span>
      </div>
      {error && (
        <div className="card p-6 text-center">
          <div className="mb-3 text-stone-500">{error}</div>
          <button className="btn-ghost" onClick={mode.kind === 'opening' ? next : onExit}>
            {mode.kind === 'opening' ? 'Try again' : 'Back'}
          </button>
        </div>
      )}
      {!puzzle && !error && <div className="p-8 text-stone-500">Loading puzzle…</div>}
      {puzzle && (
        <PuzzleSolver
          key={puzzle.id}
          puzzle={puzzle}
          onResult={onResult}
          onNext={next}
          context={
            puzzle.source === 'mine' && puzzle.playedSan ? (
              <div className="rounded-md bg-black/5 p-3 text-sm dark:bg-white/5">
                {game && (
                  <div className="mb-1 text-xs text-stone-500">
                    {game.white} vs {game.black}
                  </div>
                )}
                In the game you played <b>{puzzle.playedSan}</b>.{' '}
                {puzzle.kind === 'drill' ? 'Find the stronger opening move.' : 'There was something much better.'}
              </div>
            ) : puzzle.opening ? (
              <div className="text-sm text-stone-500">From a real game in the {puzzle.opening}.</div>
            ) : null
          }
        />
      )}
    </div>
  )
}
