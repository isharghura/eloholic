import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { track } from '../lib/analytics'
import { dailyPuzzle, todayEntry, usePuzzleStreak, type DailyEntry } from '../puzzles/daily'
import { MiniBoard } from './statsVisuals'
import { CAUSES, MIN_LOSSES } from '../stats/losses'
import { reviewedLosses, useWhyLost } from './WhyLost'

/** Home, after your games: today's puzzle and what costs you the most games. */
export function NextUp() {
  return (
    // With only one of the two to show, it gets the whole row.
    <section className="card divide-y divide-black/5 empty:hidden lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0 lg:[&>:only-child]:col-span-2 dark:divide-white/5">
      <DailyPuzzle />
      <TopReason />
    </section>
  )
}

function Tile({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`flex min-w-0 items-center gap-3 px-3 py-2.5 ${className}`}>{children}</div>
}

/** Today's puzzle, one tap from solving it, and your streak. */
function DailyPuzzle() {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null)
  const [entry, setEntry] = useState<DailyEntry | undefined>(() => todayEntry())
  const streak = usePuzzleStreak()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    dailyPuzzle()
      .then((p) => {
        if (!live) return
        setPuzzle(p)
        setEntry(todayEntry())
      })
      .catch(() => live && setFailed(true))
    const refresh = () => setEntry(todayEntry())
    window.addEventListener('eloholic-daily', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      live = false
      window.removeEventListener('eloholic-daily', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  if (failed) return null
  // Holds its place while it loads, so the list above doesn't resize.
  if (!puzzle) return <div className="h-[84px]" aria-hidden />
  const toMove = puzzle.fen.split(' ')[1] === 'w' ? 'white' : 'black'
  return (
    <Tile>
      <MiniBoard fen={puzzle.fen} size={64} orientation={toMove} />
      <div className="min-w-0 flex-1">
        <h2 className="text-base">Daily puzzle</h2>
        <p className="text-sm text-muted">
          {entry?.done ? (entry.solved ? 'Solved. A new one tomorrow.' : 'Done. A new one tomorrow.') : `${toMove === 'white' ? 'White' : 'Black'} to move.`}{' '}
          {streak === undefined ? '' : streak > 0 ? `Your streak: ${streak} ${streak === 1 ? 'day' : 'days'}` : 'Start a streak today'}
        </p>
      </div>
      {!entry?.done && (
        <Link to="/puzzles?train=daily" className="btn-ghost shrink-0" onClick={() => track('daily_puzzle_opened', { source: puzzle.source, streak })}>
          Solve
        </Link>
      )}
    </Tile>
  )
}

/** What costs you the most games, one tap from the games themselves. */
function TopReason() {
  const w = useWhyLost()
  // Holds its place while the reviews are read, so the puzzle beside it doesn't change width.
  if (w === undefined) return <div className="short:hidden" aria-hidden />
  if (!w || w.games < MIN_LOSSES) return null
  const done = reviewedLosses(w)
  const top = done >= MIN_LOSSES ? w.causes[0] : undefined
  return (
    // A small phone keeps the room for your games.
    <Tile className="short:hidden">
      <div className="min-w-0 flex-1 pl-1">
        <h2 className="text-base">Why you lost</h2>
        <p className="line-clamp-2 text-sm text-muted">
          {top
            ? `${CAUSES[top.cause].title}: ${top.losses.length} of your last ${done} rated ${w.timeClass} losses.`
            : `See what decided your last ${w.games} rated ${w.timeClass} losses.`}
        </p>
      </div>
      <Link
        to="/stats?tab=losses"
        className="btn-ghost shrink-0"
        onClick={() => track('loss_cause_opened', { cause: top?.cause, from: 'home' })}
      >
        Look
      </Link>
    </Tile>
  )
}
