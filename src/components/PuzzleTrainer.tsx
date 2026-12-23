import { ArrowLeft, Check, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { db, type PuzzleRecord } from '../db/db'
import { track } from '../lib/analytics'
import { dailyPuzzle, dailyStreak, loadLog, markDailyDone, todayEntry } from '../puzzles/daily'
import { fetchOpeningPuzzle } from '../puzzles/lichessPuzzles'
import { KIND_TITLE, NOT_DUE, pickRun, schedule, type Mode } from '../puzzles/run'
import { useSettings } from '../settings'
import { PuzzleSolver } from './PuzzleSolver'

/** Elo-style update of the local puzzle rating against a rated puzzle. */
function updateRating(puzzleRating: number, success: boolean) {
  const { puzzleRating: r, puzzleGames: n, set } = useSettings.getState()
  const k = n < 20 ? 48 : 24
  const expected = 1 / (1 + 10 ** ((puzzleRating - r) / 400))
  set({ puzzleRating: Math.round(r + k * ((success ? 1 : 0) - expected)), puzzleGames: n + 1 })
}

/** A run of puzzles: a fixed list from your own games, or one after another from lichess. */
export function PuzzleTrainer({ mode, onExit }: { mode: Mode; onExit: () => void }) {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [finished, setFinished] = useState(false)
  const [queue, setQueue] = useState<PuzzleRecord[]>([])
  const [index, setIndex] = useState(0)
  /** First-try results in this run, by position: true, false, or not there if skipped. */
  const [results, setResults] = useState<Record<number, boolean>>({})
  /** Going over the misses again: practice, so it doesn't touch the schedule or your rating. */
  const [practice, setPractice] = useState(mode.kind === 'past')
  const [more, setMore] = useState(0)
  const request = useRef(0)
  const endless = mode.kind === 'opening'

  const startRun = (list: PuzzleRecord[], again: boolean) => {
    setPractice(again)
    setResults({})
    setQueue(list)
    setIndex(0)
    setFinished(false)
    setPuzzle(list[0] ?? null)
  }

  const load = async () => {
    const mine = ++request.current
    const stale = () => request.current !== mine
    setError(null)
    setFinished(false)
    setPuzzle(null)
    try {
      if (mode.kind === 'opening') {
        const p = await fetchOpeningPuzzle(mode.family, mode.color)
        if (!stale()) setPuzzle(p)
      } else if (mode.kind === 'daily') {
        if (todayEntry()?.done) return setFinished(true)
        const p = await dailyPuzzle()
        if (!stale()) startRun([p], false)
      } else if (mode.kind === 'one' || mode.kind === 'past') {
        const p = await db.puzzles.get(mode.id)
        if (stale()) return
        if (p) startRun([p], mode.kind === 'past')
        else setError('That puzzle is gone.')
      } else {
        const list = pickRun(await db.puzzles.toArray(), mode.filter, Date.now())
        if (stale()) return
        if (list.length) startRun(list, false)
        else setError('Nothing ready here right now.')
      }
    } catch (e) {
      if (!stale()) setError((e as Error).message)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const next = async () => {
    if (endless) {
      setIndex(index + 1)
      return load()
    }
    if (index + 1 < queue.length) {
      setIndex(index + 1)
      setPuzzle(queue[index + 1])
      return
    }
    if (mode.kind === 'one' || mode.kind === 'past') return onExit()
    if (mode.kind === 'mine') setMore(pickRun(await db.puzzles.toArray(), mode.filter, Date.now()).length)
    setPuzzle(null)
    setFinished(true)
  }

  const onResult = async (success: boolean) => {
    if (!puzzle) return
    setResults((r) => ({ ...r, [index]: success }))
    if (practice) return
    if (mode.kind === 'daily') markDailyDone(puzzle.id, success)
    track('puzzle_attempted', { success, source: puzzle.source, kind: puzzle.kind })
    if (puzzle.rating) updateRating(puzzle.rating, success)
    await db.puzzleAttempts.add({ puzzleId: puzzle.id, at: Date.now(), success })
    if (puzzle.source === 'mine') {
      await db.puzzles.update(puzzle.id, schedule(puzzle, success))
    } else if (!success) {
      // Missed opening puzzles go into the review queue.
      await db.puzzles.put({ ...puzzle, ...schedule(puzzle, false) })
    } else {
      const saved = await db.puzzles.get(puzzle.id)
      if (saved && saved.due !== NOT_DUE) await db.puzzles.update(puzzle.id, schedule(puzzle, true))
      // Solved first time: nothing to review, but it belongs with your past puzzles.
      else await db.puzzles.put({ ...puzzle, ...schedule(puzzle, true), due: NOT_DUE })
    }
  }

  const title =
    mode.kind === 'daily'
      ? 'Daily puzzle'
      : mode.kind === 'opening'
        ? mode.family
        : mode.kind === 'one'
          ? 'Opening slip'
          : mode.kind === 'past'
            ? 'Past puzzle'
          : practice
            ? 'Your misses'
            : KIND_TITLE[mode.filter]
  const solved = Object.values(results).filter(Boolean).length
  const progress = endless
    ? Object.keys(results).length > 0 && `${solved} solved`
    : puzzle && queue.length > 1 && `${index + 1} of ${queue.length}`

  const header = (
    <div className="flex h-12 items-center gap-1 lg:h-auto">
      <button
        className="-ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-black/5 dark:hover:bg-white/5"
        onClick={onExit}
        aria-label="Back to puzzles"
        title="Back to puzzles"
      >
        <ArrowLeft className="h-5 w-5" aria-hidden />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-base">{title}</h1>
      <span className="shrink-0 text-sm tabular-nums text-muted">{progress}</span>
    </div>
  )

  const big = 'h-12 flex-1 text-base'
  let body: ReactNode
  if (error) {
    body = (
      <Message header={header} title={error}>
        <button className={`btn-primary ${big}`} onClick={endless ? load : onExit}>
          {endless ? 'Try again' : 'Back to puzzles'}
        </button>
      </Message>
    )
  } else if (finished && mode.kind === 'daily') {
    const streak = dailyStreak(loadLog())
    body = (
      <Message header={header} title="Today's puzzle is done" note={streak > 1 ? `${streak} days in a row. A new one tomorrow.` : 'A new one tomorrow.'}>
        <button className={`btn-primary ${big}`} onClick={onExit}>
          Done
        </button>
      </Message>
    )
  } else if (finished) {
    const missed = queue.filter((_, i) => results[i] === false)
    body = (
      <Message
        header={header}
        title={`${solved} of ${queue.length} solved`}
        note={practice || !missed.length ? undefined : 'The ones you missed come back tomorrow.'}
        results={queue.map((_, i) => results[i])}
      >
        {missed.length > 0 && (
          <button className={`btn-primary ${big}`} onClick={() => startRun(missed, true)}>
            Retry {missed.length} missed
          </button>
        )}
        <button className={`${missed.length ? 'btn-ghost' : 'btn-primary'} ${big}`} onClick={more ? load : onExit}>
          {more ? `${more} more` : 'Done'}
        </button>
      </Message>
    )
  } else if (puzzle) {
    const last = !endless && index + 1 >= queue.length
    body = (
      <PuzzleSolver
        key={`${index}|${puzzle.id}|${practice}`}
        puzzle={puzzle}
        header={header}
        onResult={onResult}
        onNext={next}
        showAnswer={mode.kind === 'past'}
        nextLabel={!last ? 'Next puzzle' : mode.kind === 'mine' ? 'See score' : 'Done'}
      />
    )
  } else {
    body = <div className="p-8 text-muted">Loading puzzle…</div>
  }

  return (
    <div className="flex h-full flex-col lg:h-[calc(100dvh-var(--bar))]">
      <div className="shrink-0 border-b border-black/5 bg-bar px-2 pt-[env(safe-area-inset-top)] lg:hidden dark:border-white/5">{header}</div>
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  )
}

/** The end of a run, or a dead end: one message in the middle and what to do next. */
function Message(props: { header: ReactNode; title: string; note?: string; results?: (boolean | undefined)[]; children: ReactNode }) {
  return (
    <div className="mx-auto flex h-full max-w-md flex-col px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:justify-center lg:gap-8">
      <div className="hidden lg:block">{props.header}</div>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center lg:flex-none">
        <div className="font-display text-3xl">{props.title}</div>
        {props.results && (
          <div className="flex flex-wrap justify-center gap-1.5" aria-hidden>
            {props.results.map((r, i) => (
              <span
                key={i}
                className="flex h-7 w-7 items-center justify-center rounded text-white"
                style={{ background: r === undefined ? 'var(--draw)' : r ? 'var(--win-solid)' : 'var(--loss-solid)' }}
              >
                {r !== undefined && (r ? <Check size={16} strokeWidth={3} /> : <X size={16} strokeWidth={3} />)}
              </span>
            ))}
          </div>
        )}
        {props.note && <div className="text-muted">{props.note}</div>}
      </div>
      <div className="flex gap-2">{props.children}</div>
    </div>
  )
}
