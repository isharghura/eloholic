import { useMemo, useState } from 'react'
import { formatGameRating, gameRating, phaseAccuracy, phaseGrade } from '../analysis/accuracy'
import { CLASS_ORDER, type MoveReview, type ReviewSummary as Summary } from '../analysis/types'
import type { GameRecord, Player } from '../db/db'
import { PHASES, type Phase } from '../lib/chess'
import { formatDate } from '../lib/format'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { WorkOnInGame } from './WorkOn'

/** Shared by the class table and the rating/phase rows so the columns line up. */
const COLS = 'grid grid-cols-[1fr_4.5rem_1.75rem_4.5rem] items-center gap-x-1.5'

const PHASE_LABEL: Record<Phase, string> = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }

export function ReviewSummary(props: {
  game: GameRecord
  summary: Summary
  moves: MoveReview[]
  onKeyMoment: (ply: number) => void
  onStart: () => void
  onRetry: () => void
  retryCount: number
}) {
  const { summary, game, moves } = props
  const [showAll, setShowAll] = useState(false)
  const phases = useMemo(() => ({ w: phaseAccuracy(moves, 'w'), b: phaseAccuracy(moves, 'b') }), [moves])

  const used = CLASS_ORDER.filter((c) => (summary.counts.white[c] ?? 0) + (summary.counts.black[c] ?? 0) > 0)
  const rows = showAll ? CLASS_ORDER : used
  const hidden = CLASS_ORDER.length - used.length

  return (
    <div className="space-y-4">
      <h2 className="text-center text-lg font-bold tracking-tight">The Autopsy</h2>
      <div className="-mt-3 text-center text-xs text-stone-500">
        {summary.opening ? `${summary.opening.eco} · ${summary.opening.name}` : 'Unknown opening'} · {formatDate(game.date)}
      </div>

      {/* Players and accuracy */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-y-3">
        <PlayerHead player={game.white} side="w" you={game.userColor === 'white'} />
        <div />
        <PlayerHead player={game.black} side="b" you={game.userColor === 'black'} />
        <AccuracyRing value={summary.accuracy.white} side="w" />
        <div className="text-center text-xs text-stone-500">Accuracy</div>
        <AccuracyRing value={summary.accuracy.black} side="b" />
      </div>

      {/* Move classes */}
      <div className="rounded-xl bg-black/[0.03] p-2 dark:bg-white/[0.03]">
        {rows.map((c) => {
          const w = summary.counts.white[c] ?? 0
          const b = summary.counts.black[c] ?? 0
          const color = CLASS_META[c].ink
          return (
            <div key={c} className={`${COLS} py-[3px] text-sm`}>
              <span className="pl-1 font-medium">{CLASS_META[c].label}</span>
              <span className={`text-center text-base font-bold tabular-nums ${w ? '' : 'opacity-25'}`} style={{ color }}>
                {w}
              </span>
              <span className="flex justify-center">
                <ClassIcon cls={c} size={22} />
              </span>
              <span className={`text-center text-base font-bold tabular-nums ${b ? '' : 'opacity-25'}`} style={{ color }}>
                {b}
              </span>
            </div>
          )
        })}
        {hidden > 0 && (
          <button
            className="mt-1 flex w-full items-center justify-center gap-1 rounded-md py-1 text-xs text-stone-500 hover:bg-black/5 dark:hover:bg-white/5"
            onClick={() => setShowAll(!showAll)}
            aria-expanded={showAll}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" className={showAll ? 'rotate-180' : ''} aria-hidden>
              <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {showAll ? 'Hide empty' : `Show all ${CLASS_ORDER.length}`}
          </button>
        )}
      </div>

      {/* Game rating and phases */}
      <div className="space-y-1.5 rounded-xl bg-black/[0.03] p-2 dark:bg-white/[0.03]">
        <div className={`${COLS} text-sm`}>
          <span className="pl-1 font-medium" title="A rough guide to how this game was played, not an official rating">
            Game rating
          </span>
          <RatingPill accuracy={summary.accuracy.white} listed={game.white.rating} side="w" />
          <span />
          <RatingPill accuracy={summary.accuracy.black} listed={game.black.rating} side="b" />
        </div>
        {PHASES.map((p) => (
          <div key={p} className={`${COLS} text-sm`}>
            <span className="pl-1 font-medium">{PHASE_LABEL[p]}</span>
            <PhaseCell value={phases.w[p]} />
            <span />
            <PhaseCell value={phases.b[p]} />
          </div>
        ))}
      </div>

      {summary.keyMoments.length > 0 && (
        <div>
          <div className="mb-1.5 text-sm font-semibold">Key moments</div>
          <div className="flex flex-wrap gap-1.5">
            {summary.keyMoments.map((p) => {
              const m = moves[p - 1]
              return (
                <button
                  key={p}
                  className="flex items-center gap-1.5 rounded-full bg-black/5 py-1 pl-1 pr-2.5 text-xs font-medium hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
                  onClick={() => props.onKeyMoment(p)}
                >
                  {m && <ClassIcon cls={m.cls} size={18} />}
                  {Math.ceil(p / 2)}
                  {p % 2 === 1 ? '.' : '…'} {m?.san}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <WorkOnInGame game={game} onJump={props.onKeyMoment} />

      <div className="space-y-2">
        <button className="btn-primary w-full py-3 text-base font-bold shadow-[0_4px_0_var(--accent-ledge)]" onClick={props.onStart}>
          Start review
        </button>
        {props.retryCount > 0 && (
          <button className="btn-ghost w-full" onClick={props.onRetry}>
            Retry your mistakes ({props.retryCount})
          </button>
        )}
      </div>
    </div>
  )
}

function PlayerHead({ player, side, you }: { player: Player; side: 'w' | 'b'; you: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <div
        className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg font-bold ring-2 ${
          side === 'w' ? 'bg-white text-stone-900 ring-black/10' : 'bg-stone-800 text-white ring-white/10'
        }`}
        aria-hidden
      >
        {player.name.slice(0, 1).toUpperCase()}
      </div>
      <div className="max-w-full truncate text-sm font-semibold" title={player.name}>
        {player.name}
      </div>
      <div className="text-[11px] text-stone-500">
        {player.rating ?? '–'}
        {you && <span className="ml-1 rounded bg-accent/20 px-1 font-semibold text-accent">you</span>}
      </div>
    </div>
  )
}

/** Donut showing accuracy, coloured by the grade it would get as a phase. */
function AccuracyRing({ value, side }: { value: number | null; side: 'w' | 'b' }) {
  const r = 30
  const c = 2 * Math.PI * r
  const color = value === null ? '#8f8f8f' : CLASS_META[phaseGrade(value)].color
  const frac = value === null ? 0 : value / 100
  return (
    <div className="relative mx-auto h-[76px] w-[76px]">
      <svg viewBox="0 0 76 76" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="38" cy="38" r={r} fill={side === 'w' ? '#fff' : '#2b2a27'} stroke="currentColor" strokeWidth="7" className="text-black/10 dark:text-white/10" />
        <circle cx="38" cy="38" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${frac * c} ${c}`} />
      </svg>
      <div className={`absolute inset-0 flex items-center justify-center text-xl font-extrabold tabular-nums ${side === 'w' ? 'text-stone-900' : 'text-white'}`}>
        {value === null ? '–' : value.toFixed(1)}
      </div>
    </div>
  )
}

/**
 * The rating a side played like. One figure when the game lists the player's
 * rating; a range, in smaller type, when accuracy is all there is to go on.
 */
function RatingPill({ accuracy, listed, side }: { accuracy: number | null; listed?: number; side: 'w' | 'b' }) {
  const rating = accuracy === null ? null : gameRating(accuracy, listed)
  const exact = rating === null || 'rating' in rating
  return (
    <div
      className={`rounded-lg text-center font-bold tabular-nums ${exact ? 'py-1.5 text-base' : 'py-2 text-xs'} ${
        side === 'w' ? 'bg-white text-stone-900 ring-1 ring-black/10' : 'bg-[#403d39] text-white'
      }`}
      title={
        rating === null
          ? undefined
          : exact
            ? `Their rating of ${listed}, moved by how accurate this game was for a player of that rating`
            : 'No rating is listed for this player, and accuracy alone only narrows it to a range'
      }
    >
      {rating ? formatGameRating(rating) : '–'}
    </div>
  )
}

function PhaseCell({ value }: { value: number | null }) {
  if (value === null) return <div className="text-center text-stone-500">–</div>
  const grade = phaseGrade(value)
  return (
    <div className="flex justify-center" title={`${value.toFixed(0)}% accuracy (${CLASS_META[grade].label.toLowerCase()})`}>
      <ClassIcon cls={grade} size={24} />
    </div>
  )
}
