import { useMemo, useState } from 'react'
import { formatGameRating, gameRating, phaseAccuracy, phaseGrade } from '../analysis/accuracy'
import { ChevronRight } from 'lucide-react'
import { CLASS_ORDER, type MoveClass, type MoveReview, type ReviewSummary as Summary } from '../analysis/types'
import type { GameRecord, Player } from '../db/db'
import { PHASES, type Phase } from '../lib/chess'
import { formatDate, formatTime } from '../lib/format'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { profilePlatform, usePlayerProfile } from '../import/useProfile'
import { PlayerAvatar } from './PlayerAvatar'
import { WorkOnInGame } from './WorkOn'

/** Shared by the class table and the rating/phase rows so the columns line up. */
const COLS = 'grid grid-cols-[1fr_5rem_1.75rem_5rem] items-center gap-x-1.5'

const PHASE_LABEL: Record<Phase, string> = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }

export function ReviewSummary(props: {
  game: GameRecord
  summary: Summary
  moves: MoveReview[]
  onKeyMoment: (ply: number) => void
}) {
  const { summary, game, moves } = props
  const [showAll, setShowAll] = useState(false)
  const phases = useMemo(() => ({ w: phaseAccuracy(moves, 'w'), b: phaseAccuracy(moves, 'b') }), [moves])

  const used = CLASS_ORDER.filter((c) => (summary.counts.white[c] ?? 0) + (summary.counts.black[c] ?? 0) > 0)
  const rows = showAll ? CLASS_ORDER : used
  const hidden = CLASS_ORDER.length - used.length
  const myColor = game.userColor === 'white' ? 'w' : game.userColor === 'black' ? 'b' : null
  // Your moments first, each side's in the order they were played.
  const moments = summary.keyMoments
    .map((p) => moves[p - 1])
    .filter((m): m is MoveReview => !!m)
    .sort((a, b) => Number(b.color === myColor) - Number(a.color === myColor) || a.ply - b.ply)

  return (
    <div className="space-y-4">
      <h2 className="text-center text-lg font-bold tracking-tight">The Autopsy</h2>
      <div className="-mt-3 text-center text-xs text-stone-500">
        {summary.opening ? `${summary.opening.eco} · ${summary.opening.name}` : 'Unknown opening'} ·{' '}
        <span className="whitespace-nowrap">
          {formatDate(game.date)}
          {/* Pasted PGNs usually carry only a date (stored as midnight), so no time for them. */}
          {game.platform !== 'pgn' && ` at ${formatTime(game.date)}`}
        </span>
      </div>

      {/* Players and accuracy */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-y-3">
        <PlayerHead game={game} side="w" />
        <div />
        <PlayerHead game={game} side="b" />
        <AccuracyRing value={summary.accuracy.white} side="w" />
        <div className="text-center text-xs text-stone-500">Accuracy</div>
        <AccuracyRing value={summary.accuracy.black} side="b" />
      </div>

      {/* Move classes */}
      <div className={RULE}>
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
      <div className={`space-y-1.5 ${RULE}`}>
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

      {moments.length > 0 && (
        <section className={RULE}>
          <h3 className="mb-1 pl-1 text-sm font-semibold">Key moments</h3>
          <ul className="divide-y divide-black/5 dark:divide-white/5">
            {moments.map((m) => (
              <li key={m.ply}>
                <button
                  className="flex w-full items-center gap-3 rounded-md px-1 py-2 text-left hover:bg-black/5 dark:hover:bg-white/5"
                  onClick={() => props.onKeyMoment(m.ply)}
                >
                  <ClassIcon cls={m.cls} size={24} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">
                      <span className="font-semibold">{moveLabel(m.ply, m.san)}</span>{' '}
                      <span className="font-medium" style={{ color: CLASS_META[m.cls].ink }}>
                        {CLASS_PHRASE[m.cls]}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-stone-500">{momentDetail(m, myColor)}</span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-stone-400" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <WorkOnInGame game={game} onJump={props.onKeyMoment} />
    </div>
  )
}

/** Separates the summary's sections: a hairline rule, as on the Stats page, rather than boxes. */
const RULE = 'border-t border-black/10 pt-3 dark:border-white/10'

const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}`

/** "6… Nf6 is a mistake", as chess.com puts it. */
const CLASS_PHRASE: Record<MoveClass, string> = {
  brilliant: 'is brilliant',
  great: 'is a great move',
  best: 'is best',
  excellent: 'is excellent',
  good: 'is good',
  book: 'is a book move',
  forced: 'is forced',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  miss: 'is a miss',
  blunder: 'is a blunder',
}

/** "You · Qf6 was best", "Opponent", "Black · Qc7 was best". */
function momentDetail(m: MoveReview, myColor: 'w' | 'b' | null): string {
  const who = myColor ? (m.color === myColor ? 'You' : 'Opponent') : m.color === 'w' ? 'White' : 'Black'
  const good = m.cls === 'brilliant' || m.cls === 'great'
  return !good && m.bestSan && m.bestSan !== m.san ? `${who} · ${m.bestSan} was best` : who
}

function PlayerHead({ game, side }: { game: GameRecord; side: 'w' | 'b' }) {
  const player: Player = side === 'w' ? game.white : game.black
  const you = game.userColor === (side === 'w' ? 'white' : 'black')
  const profile = usePlayerProfile(profilePlatform(game), player.name)
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <PlayerAvatar src={profile.avatar} name={player.name} side={side} initial className="h-14 w-14 rounded-xl text-xl" />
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
