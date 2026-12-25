import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/db'
import { useDigests, useGames } from '../db/library'
import { remember } from '../lib/remember'
import { accountKey, useSettings } from '../settings'
import { ratingTitle } from '../stats/compute'
import { myGames, weeklyReport } from '../stats/weekly'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { ShareWeekButton } from './ShareWeek'
import { MiniBoard } from './statsVisuals'
import { TimeIcon } from './TimeIcon'

const mineOf = remember(myGames)

/** This week against last: results, accuracy, rating, puzzles and your best move. Step back through earlier weeks. `alone`: on a screen that already has the title. */
export function YourWeek({ alone }: { alone?: boolean }) {
  const all = useGames()
  const analyses = useDigests()
  const attempts = useLiveQuery(() => db.puzzleAttempts.toArray(), [])
  const accounts = useSettings((s) => s.accounts)
  const [weeksAgo, setWeeksAgo] = useState(0)
  // The report is for "now"; fixed per page load.
  const [now] = useState(() => Date.now())
  const games = all ? mineOf(all, accounts) : null
  const r = useMemo(
    () =>
      games && analyses && attempts
        ? weeklyReport({ now, weeksAgo, games, analyses, puzzleAttempts: attempts })
        : null,
    [games, analyses, attempts, now, weeksAgo],
  )
  if (!games || games.length === 0 || !r) return null
  const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const step = 'btn-ghost h-9 w-9 px-0'
  return (
    <section className={alone ? '' : 'border-t border-black/10 pt-4 dark:border-white/10'}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg">
          {weeksAgo === 0 && !alone ? 'Your week' : `${day(r.start)} to ${day(r.end - 1)}`}
        </h2>
        <div className="flex gap-1 text-sm">
          {r.games > 0 && <ShareWeekButton r={r} />}
          <button className={step} onClick={() => setWeeksAgo(weeksAgo + 1)} aria-label="Previous week">
            <ChevronLeft size={18} aria-hidden />
          </button>
          <button className={step} onClick={() => setWeeksAgo(weeksAgo - 1)} disabled={weeksAgo === 0} aria-label="Next week">
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
      </div>
      {r.games === 0 ? (
        <p className="text-sm text-muted">No games {weeksAgo === 0 ? 'yet this week' : 'that week'}.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
          <Stat label={`${r.games === 1 ? 'Game' : 'Games'}, ${r.wdl.win} won`} value={String(r.games)} />
          {r.accuracy !== null && <Stat label="Accuracy" value={`${r.accuracy.toFixed(0)}%`} change={r.prev.accuracy === null ? null : r.accuracy - r.prev.accuracy} />}
          {r.rating && <Stat icon={<TimeIcon timeClass={r.rating.timeClass} className="h-4 w-4 shrink-0" />} label={ratingTitle(r.rating, [...accounts.map(accountKey), r.rating.owner])} value={String(r.rating.to)} change={r.rating.to - r.rating.from} />}
          {r.puzzlesSolved > 0 && <Stat label={r.puzzlesSolved === 1 ? 'Puzzle solved' : 'Puzzles solved'} value={String(r.puzzlesSolved)} />}
          {r.bestMove && (
            <Link to={`/review/${encodeURIComponent(r.bestMove.gameId)}?ply=${r.bestMove.ply}`} className="flex items-center gap-3 rounded-lg hover:opacity-80">
              <MiniBoard fen={r.bestMove.fenBefore} size={64} orientation={r.bestMove.fenBefore.split(' ')[1] === 'w' ? 'white' : 'black'} arrow={r.bestMove.uci} />
              <span className="text-sm">
                <span className="flex items-center gap-1.5 text-base font-semibold">
                  <ClassIcon cls={r.bestMove.cls} size={18} />
                  {Math.ceil(r.bestMove.ply / 2)}
                  {r.bestMove.ply % 2 ? '.' : '…'} {r.bestMove.san}
                </span>
                <span className="text-muted">
                  {CLASS_META[r.bestMove.cls].label} against {r.bestMove.opponent}
                </span>
              </span>
            </Link>
          )}
        </div>
      )}
    </section>
  )
}

/** `change`: against last week, shown once it rounds to something. */
function Stat(props: { icon?: React.ReactNode; label: string; value: string; change?: number | null }) {
  const d = Math.round(props.change ?? 0)
  return (
    <div>
      <div className="flex items-baseline gap-1.5">
        <span className="font-display text-2xl tabular-nums">{props.value}</span>
        {d !== 0 && (
          <span className={`text-sm font-semibold tabular-nums ${d > 0 ? 'text-[var(--chip-win-ink)]' : 'text-[var(--chip-loss-ink)]'}`}>
            {d > 0 ? '+' : '−'}
            {Math.abs(d)}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-sm text-muted">
        {props.icon}
        {props.label}
      </div>
    </div>
  )
}
