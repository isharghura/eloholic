import { Link } from 'react-router-dom'
import type { GameRecord } from '../db/db'
import type { MoveClass, ReviewSummary } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { formatShortDate, formatTime, pct } from '../lib/format'

const RESULT_STYLE = {
  win: 'bg-[var(--chip-win-bg)] text-[var(--chip-win-ink)]',
  loss: 'bg-[var(--chip-loss-bg)] text-[var(--chip-loss-ink)]',
  draw: 'bg-[var(--chip-draw-bg)] text-[var(--chip-draw-ink)]',
}

/** The errors a row counts, worst first. */
const ERRORS: MoveClass[] = ['blunder', 'mistake', 'miss']

export function GameRow({
  game,
  analysed,
  reviewing,
  summary,
  fresh,
  onOpen,
}: {
  game: GameRecord
  analysed?: boolean
  reviewing?: boolean
  /** This game's review, if it has one: shows your accuracy and your errors in the row. */
  summary?: Pick<ReviewSummary, 'accuracy' | 'counts'>
  /** Not opened yet: marked with a dot. */
  fresh?: boolean
  /** Called when the row is opened (for analytics). */
  onOpen?: () => void
}) {
  const side = game.userColor
  // Our own accuracy once reviewed (what the review shows), else the site's.
  const acc = side ? (summary?.accuracy?.[side] ?? game.platformAccuracy?.[side]) : undefined
  const errors = side && summary ? ERRORS.map((cls) => ({ cls, n: summary.counts?.[side]?.[cls] ?? 0 })).filter((e) => e.n > 0) : []
  const reviewed = analysed || !!summary
  return (
    <Link
      to={`/review/${encodeURIComponent(game.id)}`}
      onClick={onOpen}
      className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03] sm:grid-cols-[auto_1fr_1fr_auto]"
    >
      <span
        className={`chip w-8 text-center ${game.userResult ? RESULT_STYLE[game.userResult] : 'bg-black/5 dark:bg-white/10'}`}
        title={game.result}
      >
        {game.userResult ? game.userResult[0].toUpperCase() : game.result === '1/2-1/2' ? '½' : game.result}
      </span>
      <div className="min-w-0 text-sm">
        <div className="truncate">
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-white ring-1 ring-black/30" />
          <span className={game.userColor === 'white' ? 'font-semibold' : ''}>{game.white.name}</span>
          {game.white.rating && <span className="text-muted"> {game.white.rating}</span>}
        </div>
        <div className="truncate">
          <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-stone-800 ring-1 ring-black/30" />
          <span className={game.userColor === 'black' ? 'font-semibold' : ''}>{game.black.name}</span>
          {game.black.rating && <span className="text-muted"> {game.black.rating}</span>}
        </div>
      </div>
      <div className="hidden min-w-0 text-sm text-muted sm:block">
        <div className="truncate">{game.opening ?? '-'}</div>
        <div className="text-xs">
          {game.timeClass} · {Math.ceil(game.plies / 2)} moves · {game.platform === 'chesscom' ? 'chess.com' : game.platform}
        </div>
      </div>
      <div className="text-right text-xs text-muted sm:w-40">
        <div className="flex items-center justify-end gap-1.5">
          {fresh && <span className="h-1.5 w-1.5 rounded-full bg-accent" title="Not opened yet" aria-label="Not opened yet" />}
          {/* Pasted PGNs often carry only a date (stored as midnight), so their time would be made up. */}
          <span className="whitespace-nowrap">
            {formatShortDate(game.date)}
            {game.platform !== 'pgn' && ` · ${formatTime(game.date)}`}
          </span>
        </div>
        <div className="flex items-center justify-end gap-1.5">
          {acc !== undefined && <span className="chip bg-black/5 px-1.5 py-0 dark:bg-white/10">{pct(acc)}%</span>}
          {errors.map(({ cls, n }) => (
            <span key={cls} className="flex items-center gap-0.5 tabular-nums" title={`${n} ${cls}${n === 1 ? '' : cls === 'miss' ? 'es' : 's'}`}>
              <ClassIcon cls={cls} size={14} />
              {n}
            </span>
          ))}
          {reviewed && errors.length === 0 && <span className="chip bg-accent/20 px-1.5 py-0 text-accent">reviewed</span>}
          {!reviewed && reviewing && <span className="chip bg-black/5 px-1.5 py-0 dark:bg-white/10">reviewing…</span>}
        </div>
      </div>
    </Link>
  )
}
