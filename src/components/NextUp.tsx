import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { track } from '../lib/analytics'
import { dailyPuzzle, dailyStreak, loadLog, todayEntry, type DailyEntry } from '../puzzles/daily'
import { MiniBoard } from './statsVisuals'
import { useWorkOn } from './WorkOn'

/** Home, after your games: today's puzzle and the one habit most worth fixing. */
export function NextUp() {
  return (
    <section className="card divide-y divide-black/5 lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0 dark:divide-white/5">
      <DailyPuzzle />
      {/* A small phone keeps the room for your games. */}
      <div className="short:hidden">
        <TopHabit />
      </div>
    </section>
  )
}

function Tile({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">{children}</div>
}

/** Today's puzzle, one tap from solving it, and your streak. */
function DailyPuzzle() {
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null)
  const [entry, setEntry] = useState<DailyEntry | undefined>(() => todayEntry())
  const [streak, setStreak] = useState(() => dailyStreak(loadLog()))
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
    const refresh = () => {
      setEntry(todayEntry())
      setStreak(dailyStreak(loadLog()))
    }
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
          {entry?.done ? (entry.solved ? 'Solved. A new one tomorrow.' : 'Done. A new one tomorrow.') : `${toMove === 'white' ? 'White' : 'Black'} to move`}
          {streak > 1 && ` ${entry?.done ? '' : '· '}${streak} days in a row`}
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

function TopHabit() {
  const top = useWorkOn()?.items[0]
  if (!top) return null
  return (
    <Tile>
      <div className="min-w-0 flex-1 pl-1">
        <h2 className="text-base">{top.title}</h2>
        <p className="line-clamp-2 text-sm text-muted">{top.evidence}</p>
      </div>
      <Link
        to={top.practice?.to ?? '/stats?tab=mistakes'}
        className="btn-ghost shrink-0"
        onClick={() => track('work_on_opened', { theme: top.theme, to: top.practice ? 'practice' : 'stats' })}
      >
        {top.practice ? 'Practise' : 'Look'}
      </Link>
    </Tile>
  )
}
