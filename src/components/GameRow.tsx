import { Link } from 'react-router-dom'
import type { GameRecord } from '../db/db'
import type { MoveClass, ReviewSummary } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { formatShortDate, formatTime, pct } from '../lib/format'

const RESULT = {
  win: { label: 'Won', ink: 'text-[var(--chip-win-ink)]' },
  loss: { label: 'Lost', ink: 'text-[var(--chip-loss-ink)]' },
  draw: { label: 'Draw', ink: 'text-muted' },
}

/** One column per thing, shared by the rows and their header. Narrow screens have the result, the players and the rest. */
const COLUMNS = 'grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-2.5 px-3 md:px-4 md:grid-cols-[2.25rem_minmax(0,5fr)_minmax(0,6fr)_4.5rem_7rem_5rem] md:gap-4'

/** The errors a row counts, worst first. */
const ERRORS: MoveClass[] = ['blunder', 'mistake', 'miss']

/** Names the columns above a list of rows, where there's room for columns. */
export function GameListHeader() {
  return (
    <div className={`${COLUMNS} hidden h-8 text-xs text-muted md:grid`}>
      <span className="col-span-2">Players</span>
      <span>Opening</span>
      <span className="text-right">Accuracy</span>
      <span>Mistakes</span>
      <span className="text-right">Date</span>
    </div>
  )
}

/** A colour square, a name and a rating. */
function Side({ game, color }: { game: GameRecord; color: 'white' | 'black' }) {
  const player = game[color]
  return (
    <div className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ring-1 ${color === 'white' ? 'bg-white ring-black/30' : 'bg-black ring-black/30 dark:ring-white/25'}`} />
      <span className={`truncate ${game.userColor === color ? 'font-semibold' : ''}`}>{player.name}</span>
      {player.rating && <span className="shrink-0 tabular-nums text-muted">{player.rating}</span>}
    </div>
  )
}

export function GameRow({
  game,
  reviewing,
  summary,
  fresh,
  onOpen,
}: {
  game: GameRecord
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
  const counts = side && summary?.counts?.[side]
  const errors = counts ? ERRORS.map((cls) => ({ cls, n: counts[cls] ?? 0 })) : []
  const clean = errors.every((e) => e.n === 0)
  const moves = Math.ceil(game.plies / 2)
  const details = [
    game.timeClass !== 'unknown' && game.timeClass[0].toUpperCase() + game.timeClass.slice(1),
    `${moves} ${moves === 1 ? 'move' : 'moves'}`,
    game.platform === 'pgn' ? 'PGN' : game.platform === 'chesscom' ? 'chess.com' : game.platform,
  ]
    .filter(Boolean)
    .join(' · ')
  const result = game.userResult && RESULT[game.userResult]
  return (
    <Link
      to={`/review/${encodeURIComponent(game.id)}`}
      onClick={onOpen}
      className={`${COLUMNS} py-2 text-sm md:py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.03]`}
    >
      <span className={`font-semibold ${result ? result.ink : 'text-muted'}`} title={game.result}>
        {result ? result.label : game.result === '1/2-1/2' ? 'Draw' : game.result === '*' ? '–' : game.result}
      </span>
      <div className="min-w-0">
        <Side game={game} color="white" />
        <Side game={game} color="black" />
      </div>
      <div className="hidden min-w-0 md:block">
        <div className="truncate">{game.opening ?? '–'}</div>
        <div className="truncate text-xs text-muted">
          {details}
        </div>
      </div>
      {/* Phones: the date over the rest, on the right. From md each is a column of its own. */}
      <div className="flex flex-col items-end md:contents">
        <div className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted md:order-last md:justify-end md:text-right">
          {fresh && <span className="h-1.5 w-1.5 rounded-full bg-accent" title="Not opened yet" aria-label="Not opened yet" />}
          {/* Pasted PGNs often carry only a date (stored as midnight), so their time would be made up. */}
          <span>
            <span className="md:block md:text-sm">{formatShortDate(game.date)}</span>
            {game.platform !== 'pgn' && (
              <>
                <span className="md:hidden"> · </span>
                <span className="md:block">{formatTime(game.date)}</span>
              </>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5 md:contents">
          <span className="text-right font-semibold tabular-nums">{acc !== undefined && `${pct(acc)}%`}</span>
          <span className="flex items-center gap-1.5 text-xs md:grid md:grid-cols-3 md:gap-1">
            {counts && !clean ? (
              errors.map(({ cls, n }) => (
                // On desktop each kind keeps its place, so they line up down the list.
                <span
                  key={cls}
                  className={`flex items-center gap-0.5 tabular-nums md:gap-1 ${n === 0 ? 'max-md:hidden md:invisible' : ''}`}
                  title={`${n} ${cls}${n === 1 ? '' : cls === 'miss' ? 'es' : 's'}`}
                >
                  <ClassIcon cls={cls} size={14} />
                  {n}
                </span>
              ))
            ) : (
              <span className="text-muted md:col-span-3 md:text-sm">
                {counts ? (
                  <>
                    <span className="md:hidden">Clean</span>
                    <span className="max-md:hidden">None</span>
                  </>
                ) : summary ? 'Reviewed' : reviewing ? 'Reviewing…' : 'Review'}
              </span>
            )}
          </span>
        </div>
      </div>
    </Link>
  )
}
