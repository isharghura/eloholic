import { ArrowLeft, Check, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { db, type PuzzleRecord } from '../db/db'
import { track } from '../lib/analytics'
import { dailyPuzzle, markDailyDone, todayEntry, usePuzzleStreak } from '../puzzles/daily'
import { fetchOpeningPuzzle } from '../puzzles/lichessPuzzles'
import { nextRated, ratingAfter, usePuzzleRating } from '../puzzles/rated'
import { KIND_TITLE, NOT_DUE, pickRun, schedule, type Mode } from '../puzzles/run'
import { useSettings } from '../settings'
import { PuzzleSolver } from './PuzzleSolver'

/** A run of puzzles: a fixed list from your own games, or one after another at your level or in an opening. */
export function PuzzleTrainer({ mode, onExit, onRated }: { mode: Mode; onExit: () => void; onRated: () => void }) {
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
  const endless = mode.kind === 'opening' || mode.kind === 'rated'
  const rating = usePuzzleRating()
  /** How much the puzzle on the board moved your rating. */
  const [change, setChange] = useState<number | null>(null)
  const streak = usePuzzleStreak() ?? 0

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
    setChange(null)
    try {
      if (mode.kind === 'opening') {
        const p = await fetchOpeningPuzzle(mode.family, mode.color)
        if (!stale()) setPuzzle(p)
      } else if (mode.kind === 'rated') {
        const p = await nextRated(rating!)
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

  // A puzzle at your level has to wait for the level, read from your games the first time.
  const ready = mode.kind !== 'rated' || rating !== undefined
  useEffect(() => {
    if (ready) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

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
    track('puzzle_attempted', { success, source: puzzle.source, kind: puzzle.kind, mode: mode.kind })
    if (puzzle.rating && rating !== undefined) {
      const { puzzleGames, set } = useSettings.getState()
      const after = ratingAfter(rating, puzzle.rating, success, puzzleGames)
      set({ puzzleRating: after, puzzleGames: puzzleGames + 1 })
      setChange(after - rating)
    }
    await db.puzzleAttempts.add({ puzzleId: puzzle.id, at: Date.now(), success })
    if (puzzle.source === 'mine') {
      await db.puzzles.update(puzzle.id, schedule(puzzle, success))
    } else if (!success) {
      // Missed lichess puzzles go into the review queue.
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
      : mode.kind === 'rated'
        ? 'Puzzles'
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
  const count = endless
    ? mode.kind === 'opening' && Object.keys(results).length > 0 && `${solved} solved`
    : puzzle && queue.length > 1 && `${index + 1} of ${queue.length}`
  const progress =
    rating !== undefined && (mode.kind === 'rated' || change !== null) ? (
      <>
        {count && `${count}, `}
        Rating <b className="text-base text-stone-900 dark:text-stone-100">{rating}</b>
        {change !== null && (
          <span className={`ml-1 font-semibold ${change < 0 ? 'text-[var(--chip-loss-ink)]' : 'text-[var(--chip-win-ink)]'}`}>
            {change < 0 ? '−' : '+'}
            {Math.abs(change)}
          </span>
        )}
      </>
    ) : (
      count
    )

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
    body = (
      <Message header={header} title="Today's puzzle is done" note={streak > 1 ? `${streak} days in a row. A new one tomorrow.` : 'A new one tomorrow.'}>
        <button className={`btn-primary ${big}`} onClick={onExit}>
          Done
        </button>
      </Message>
    )
  } else if (finished) {
    const missed = queue.filter((_, i) => results[i] === false)
    /** That was every mistake there is for now: carry on with puzzles at your level. */
    const allDone = mode.kind === 'mine' && mode.filter === 'auto' && more === 0
    const notes = [!practice && missed.length > 0 && 'The ones you missed come back tomorrow.', allDone && 'No more mistakes ready for now.']
    body = (
      <Message
        header={header}
        title={`${solved} of ${queue.length} solved`}
        note={notes.filter(Boolean).join(' ')}
        results={queue.map((_, i) => results[i])}
      >
        {missed.length > 0 && (
          <button className={`btn-primary ${big}`} onClick={() => startRun(missed, true)}>
            Retry {missed.length} missed
          </button>
        )}
        <button className={`${missed.length ? 'btn-ghost' : 'btn-primary'} ${big}`} onClick={more ? load : allDone ? onRated : onExit}>
          {more ? `${more} more` : allDone ? 'Puzzles at my level' : 'Done'}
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
