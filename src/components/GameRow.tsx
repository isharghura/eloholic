import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import type { GameRecord } from '../db/db'
import type { ReviewSummary } from '../analysis/types'
import { isBotGame } from '../import/owner'
import { playerPlatform, usePlayerProfile } from '../import/useProfile'
import { formatShortDate, formatTime, formatTimeControl, formatTinyDate, pct } from '../lib/format'
import { PlayerAvatar } from './PlayerAvatar'
import { PlayerFlag } from './PlayerFlag'
import { TimeIcon } from './TimeIcon'

const RESULT = {
  win: { label: 'Won', sign: '+', color: 'bg-[var(--chip-win-ink)]' },
  loss: { label: 'Lost', sign: '−', color: 'bg-[var(--chip-loss-ink)]' },
  draw: { label: 'Draw', sign: '=', color: 'bg-muted' },
}

/** Points for White and Black. */
const POINTS = { '1-0': ['1', '0'], '0-1': ['0', '1'], '1/2-1/2': ['½', '½'], '*': ['–', '–'] }

/**
 * One column per thing, shared by the rows and their header: time, players, result, accuracy, moves, date. Phones have the moves under the date.
 * The layout goes by the list's own width, so a narrow column on a wide screen gets the phone one.
 */
const COLUMNS =
  'grid grid-cols-[2.125rem_minmax(0,1fr)_1rem_2.375rem_3.375rem] items-center gap-1.5 px-2.5 @2xl:grid-cols-[3.5rem_minmax(0,1fr)_3.5rem_5rem_3.5rem_5.5rem] @2xl:gap-4 @2xl:px-4'

/** Names the columns above a list of rows, where there's room for it. */
export function GameListHeader() {
  return (
    // Its own line below, not the list's: where the header is hidden, so is the line.
    <div className="@container border-b-0!">
      <div className={`${COLUMNS} hidden h-8 border-b border-black/5 text-xs text-muted @2xl:grid dark:border-white/5`}>
        <span className="col-start-2">Players</span>
        <span>Result</span>
        <span className="text-right">Accuracy</span>
        <span className="text-right">Moves</span>
        <span className="text-right">Date</span>
      </div>
    </div>
  )
}

/** True once the row has stayed on screen for a moment, so scrolling past doesn't look players up. */
function useSeenOnScreen(ref: RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen || !ref.current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const watch = new IntersectionObserver(([entry]) => {
      clearTimeout(timer)
      if (entry.isIntersecting) timer = setTimeout(() => setSeen(true), 150)
    })
    watch.observe(ref.current)
    return () => {
      clearTimeout(timer)
      watch.disconnect()
    }
  }, [ref, seen])
  return seen
}

/** Picture, colour, name, rating and flag. */
function Side({ game, color, wait }: { game: GameRecord; color: 'white' | 'black'; wait: boolean }) {
  const player = game[color]
  const profile = usePlayerProfile(playerPlatform(game, color), player.name, wait)
  return (
    <div className="flex h-6 items-center gap-1 @max-2xl:text-[13px] @2xl:gap-1.5">
      <PlayerAvatar src={profile.avatar} name={player.name} className="h-5 w-5 rounded-sm text-[11px]" />
      {/* Phones have no room for it; White is always the one on top. */}
      <span
        className={`hidden h-2.5 w-2.5 shrink-0 rounded-sm ring-1 @2xl:block ${color === 'white' ? 'bg-white ring-black/30' : 'bg-black ring-black/30 dark:ring-white/25'}`}
      />
      <span className={`truncate ${game.userColor === color ? 'font-semibold' : ''}`}>{player.name}</span>
      {player.rating && <span className="shrink-0 text-[11px] tabular-nums text-muted @2xl:text-sm">{player.rating}</span>}
      <PlayerFlag profile={profile} className="h-[11px] w-4 @2xl:h-3 @2xl:w-[18px]" />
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
  /** This game's review, if it has one: shows its accuracies in the row. */
  summary?: Pick<ReviewSummary, 'accuracy'>
  /** Not opened yet: marked with a dot. */
  fresh?: boolean
  /** Called when the row is opened (for analytics). */
  onOpen?: () => void
}) {
  const row = useRef<HTMLAnchorElement>(null)
  const wait = !useSeenOnScreen(row)
  // Our own accuracies once reviewed (what the review shows), else the site's. Never one of each.
  const accuracy = summary?.accuracy ?? game.platformAccuracy
  const moves = Math.ceil(game.plies / 2)
  const bot = isBotGame(game)
  const time = formatTimeControl(game.timeControl) ?? (bot ? 'Bot' : game.timeClass !== 'unknown' ? game.timeClass : game.platform === 'pgn' ? 'PGN' : '')
  const kind = [bot && 'Against a bot', game.timeClass !== 'unknown' && game.timeClass].filter(Boolean).join(', ')
  const result = game.userResult && RESULT[game.userResult]
  const points = POINTS[game.result]
  const score = points.map((p, i) => (
    <span key={i} className="block h-6 leading-6">
      {p}
    </span>
  ))
  return (
    <div className="@container">
      <Link
        ref={row}
        to={`/review/${encodeURIComponent(game.id)}`}
        onClick={onOpen}
        className={`${COLUMNS} relative py-1.5 text-sm hover:bg-black/[0.03] dark:hover:bg-white/[0.03]`}
      >
        {fresh && (
          <span className="absolute top-1/2 left-[3px] h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-accent @2xl:left-1.5" title="Not opened yet" aria-label="Not opened yet" />
        )}
        <span className="flex flex-col items-center gap-0.5 text-[11px] whitespace-nowrap text-muted @2xl:text-xs" title={kind}>
          <TimeIcon timeClass={game.timeClass} bot={bot} className="h-5 w-5" />
          {kind && <span className="sr-only">{kind}</span>}
          <span className="first-letter:capitalize">{time}</span>
        </span>
        <div className="min-w-0">
          <Side game={game} color="white" wait={wait} />
          <Side game={game} color="black" wait={wait} />
        </div>
        <div className="flex items-center gap-2.5 tabular-nums">
          <span className={`w-3 text-center ${result ? '@max-2xl:hidden' : ''}`}>{score}</span>
          {result && (
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-[3px] text-sm leading-none font-bold text-white dark:text-black ${result.color}`}
              role="img"
              aria-label={result.label}
              title={result.label}
            >
              {result.sign}
            </span>
          )}
        </div>
        <div className="text-right text-xs tabular-nums @2xl:text-sm">
          {accuracy ? (
            (['white', 'black'] as const).map((color) => (
              <span key={color} className={`block h-6 leading-6 ${game.userColor === color ? 'font-semibold' : 'text-muted'}`}>
                {accuracy[color] == null ? '–' : accuracy[color] === 100 ? '100%' : `${pct(accuracy[color])}%`}
              </span>
            ))
          ) : (
            <span className="text-muted @max-2xl:text-[11px]">
              {reviewing ? (
                <span title="Reviewing">
                  <span className="@max-2xl:sr-only">Reviewing</span>…
                </span>
              ) : (
                'Review'
              )}
            </span>
          )}
        </div>
        <div className="hidden text-right tabular-nums @2xl:block">{moves}</div>
        <div className="text-right text-[11px] whitespace-nowrap text-muted @2xl:text-xs">
          <span className="block @2xl:hidden">{formatTinyDate(game.date)}</span>
          <span className="block @2xl:hidden">
            {moves} {moves === 1 ? 'move' : 'moves'}
          </span>
          <span className="hidden text-sm @2xl:block">{formatShortDate(game.date)}</span>
          {/* Pasted PGNs often carry only a date (stored as midnight), so their time would be made up. */}
          {game.platform !== 'pgn' && <span className="hidden @2xl:block">{formatTime(game.date)}</span>}
        </div>
      </Link>
    </div>
  )
}
