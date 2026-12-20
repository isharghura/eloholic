import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { dailyPuzzle, dailyStreak, loadLog, todayEntry, type DailyEntry } from '../puzzles/daily'
import { track } from '../lib/analytics'
import { MiniBoard } from './statsVisuals'
import { Card } from './statsUi'

/** Home: today's puzzle, one tap from solving it, and your streak. */
export function DailyPuzzleCard() {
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

  if (failed || !puzzle) return null
  const toMove = puzzle.fen.split(' ')[1] === 'w' ? 'white' : 'black'
  const fromYou = puzzle.source === 'mine'
  return (
    <Card
      title="Daily puzzle"
      note={streak > 0 ? `${streak} ${streak === 1 ? 'day' : 'days'} in a row` : 'One puzzle a day, about a minute'}
    >
      <div className="flex items-center gap-4">
        <MiniBoard fen={puzzle.fen} size={112} orientation={toMove} />
        <div className="min-w-0 space-y-2 text-sm">
          <div>
            <div className="font-semibold">{toMove === 'white' ? 'White' : 'Black'} to move</div>
            <div className="text-stone-500">{fromYou ? 'A tactic you missed in one of your games.' : "lichess's puzzle of the day."}</div>
          </div>
          {entry?.done ? (
            <div className="text-stone-500">{entry.solved ? 'Solved. A new one tomorrow.' : 'Done for today. A new one tomorrow.'}</div>
          ) : (
            <Link to="/puzzles?train=daily" className="btn-primary" onClick={() => track('daily_puzzle_opened', { source: puzzle.source, streak })}>
              Solve it
            </Link>
          )}
        </div>
      </div>
    </Card>
  )
}
