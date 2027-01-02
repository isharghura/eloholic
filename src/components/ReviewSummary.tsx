import { useMemo, useState } from 'react'
import { formatGameRating, phaseAccuracy, phaseGrade, playedLike } from '../analysis/accuracy'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { TACTIC_KINDS, tacticsIn, type TacticKind } from '../analysis/tactics'
import { CLASS_ORDER, type MoveClass, type MoveReview, type ReviewSummary as Summary } from '../analysis/types'
import type { GameRecord, Player } from '../db/db'
import type { PositionEval } from '../engine/types'
import { PHASES, type Phase } from '../lib/chess'
import { capital, formatDate, formatTime } from '../lib/format'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { playerPlatform, usePlayerProfile } from '../import/useProfile'
import { PlayerAvatar } from './PlayerAvatar'
import { movesFrom } from '../stats/digest'
import { CAUSES, lossOf } from '../stats/losses'

/** White's figure, what it counts, black's: the columns line up under the two players. */
const COLS = 'grid grid-cols-[1fr_9rem_1fr] items-center'

const TOP_MOMENTS = 3

const TACTIC_LABEL: Record<TacticKind, string> = { found: 'Found', missed: 'Missed', allowed: 'Allowed', hanging: 'Left hanging' }

const PHASE_LABEL: Record<Phase, string> = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }

export function ReviewSummary(props: {
  game: GameRecord
  summary: Summary
  moves: MoveReview[]
  /** The evaluation of every position, for the accuracy in each phase. */
  positions: PositionEval[]
  onKeyMoment: (ply: number) => void
}) {
  const { summary, game, moves, positions } = props
  const [open, setOpen] = useState(false)
  const phases = useMemo(() => ({ w: phaseAccuracy(positions, moves, 'w'), b: phaseAccuracy(positions, moves, 'b') }), [positions, moves])

  const myColor = game.userColor === 'white' ? 'w' : game.userColor === 'black' ? 'b' : null
  const loss = useMemo(() => {
    if (!myColor || game.userResult !== 'loss') return null
    const own = movesFrom(moves, myColor)
    return lossOf(game, own.moves, own.told)
  }, [game, moves, myColor])
  // What lost you the game first, then your moments before the opponent's, in the order they were played.
  const moments = [...new Set([...(loss ? [loss.ply] : []), ...summary.keyMoments])]
    .map((p) => moves[p - 1])
    .filter((m): m is MoveReview => !!m)
    .sort((a, b) => Number(b.ply === loss?.ply) - Number(a.ply === loss?.ply) || Number(b.color === myColor) - Number(a.color === myColor) || a.ply - b.ply)

  const momentRow = (m: MoveReview) => <Moment key={m.ply} move={m} detail={m.ply === loss?.ply ? `Why you lost: ${CAUSES[loss.cause].title.toLowerCase()}` : momentDetail(m, myColor)} onClick={() => props.onKeyMoment(m.ply)} />

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <PlayerTile game={game} side="w" summary={summary} />
        <PlayerTile game={game} side="b" summary={summary} />
      </div>

      {/* Every label, also the ones nobody got, so each is in the same place in every game. */}
      <div>
        {CLASS_ORDER.map((c) => (
          <CountRow key={c} cls={c} white={summary.counts.white[c] ?? 0} black={summary.counts.black[c] ?? 0} />
        ))}
      </div>

      {moments.length > 0 && (
        <section className={RULE}>
          <h3 className="mb-0.5 text-base">Key moments</h3>
          {/* One fewer on a short phone, to keep it near one screen. */}
          <ul className="divide-y divide-black/5 max-lg:[@media(max-height:600px)]:[&>*:nth-child(n+3)]:hidden dark:divide-white/5">
            {moments.slice(0, TOP_MOMENTS).map(momentRow)}
          </ul>
        </section>
      )}

      <button
        className="flex h-10 w-full items-center justify-center gap-1 rounded-md text-sm text-muted hover:bg-black/5 dark:hover:bg-white/5"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? 'Less detail' : 'More detail'}
        <ChevronDown size={16} className={open ? 'rotate-180' : ''} aria-hidden />
      </button>

      {open && (
        <>
          {moments.length > TOP_MOMENTS && (
            <section className={RULE}>
              <h3 className="mb-0.5 text-base">More moments</h3>
              <ul className="divide-y divide-black/5 dark:divide-white/5">{moments.slice(TOP_MOMENTS).map(momentRow)}</ul>
            </section>
          )}
          <Tactics moves={moves} positions={positions} onPick={props.onKeyMoment} />
          <section className={RULE}>
            <h3 className="mb-1 text-base">By phase</h3>
            {PHASES.map((p) => (
              <div key={p} className={`${COLS} py-0.5 text-sm`}>
                <PhaseCell value={phases.w[p]} />
                <span className="text-center">{PHASE_LABEL[p]}</span>
                <PhaseCell value={phases.b[p]} />
              </div>
            ))}
          </section>
          <div className="text-center text-xs text-muted">
            <div>{summary.opening ? `${summary.opening.eco} ${summary.opening.name}` : 'Unknown opening'}</div>
            <div>
              {formatDate(game.date)}
              {/* Pasted PGNs usually carry only a date (stored as midnight), so no time for them. */}
              {game.platform !== 'pgn' && ` at ${formatTime(game.date)}`}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** How many tactics each side found, missed and allowed. A count opens its moves, and a move goes to the board. */
function Tactics(props: { moves: MoveReview[]; positions: PositionEval[]; onPick: (ply: number) => void }) {
  const { moves, positions } = props
  const tactics = useMemo(() => tacticsIn(moves, positions), [moves, positions])
  const [shown, setShown] = useState<`${'w' | 'b'} ${TacticKind}` | null>(null)
  return (
    <section className={RULE}>
      <h3 className="text-base">Tactics</h3>
      <p className="mb-1 text-xs text-muted">Clear ones only: forks, pieces won, sacrifices, short mates.</p>
      {TACTIC_KINDS.map((kind) => {
        const of = (side: 'w' | 'b') => tactics.filter((t) => t.kind === kind && t.move.color === side)
        const figure = (side: 'w' | 'b') => {
          const n = of(side).length
          const key = `${side} ${kind}` as const
          if (!n) return <span className="text-center text-base font-bold tabular-nums opacity-25">0</span>
          return (
            <button
              className={`mx-auto h-8 w-12 rounded-md text-base font-bold tabular-nums hover:bg-black/10 dark:hover:bg-white/10 ${shown === key ? 'bg-black/10 dark:bg-white/10' : 'bg-black/5 dark:bg-white/5'}`}
              onClick={() => setShown(shown === key ? null : key)}
              aria-expanded={shown === key}
              aria-label={`${side === 'w' ? 'White' : 'Black'}, ${TACTIC_LABEL[kind].toLowerCase()}: ${n}`}
            >
              {n}
            </button>
          )
        }
        const open = shown === `w ${kind}` ? of('w') : shown === `b ${kind}` ? of('b') : []
        return (
          <div key={kind}>
            <div className={`${COLS} min-h-9 text-sm`}>
              {figure('w')}
              <span className="text-center">{TACTIC_LABEL[kind]}</span>
              {figure('b')}
            </div>
            {open.length > 0 && (
              <ul className="my-1 divide-y divide-black/5 dark:divide-white/5">
                {open.map(({ move, what }) => (
                  <Moment key={move.ply} move={move} detail={capital(what)} onClick={() => props.onPick(move.ply)} />
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </section>
  )
}

function CountRow({ cls, white, black }: { cls: MoveClass; white: number; black: number }) {
  const figure = (n: number) => (
    <span className={`text-center text-base font-bold tabular-nums ${n ? '' : 'opacity-25'}`} style={{ color: CLASS_META[cls].ink }}>
      {n}
    </span>
  )
  return (
    <div className={`${COLS} h-6.5 text-sm`}>
      {figure(white)}
      <span className="flex items-center gap-2 pl-4">
        <ClassIcon cls={cls} size={20} />
        {CLASS_META[cls].label}
      </span>
      {figure(black)}
    </div>
  )
}

function Moment({ move: m, detail, onClick }: { move: MoveReview; detail: string; onClick: () => void }) {
  return (
    <li>
      <button className="flex h-12 w-full items-center gap-3 rounded-md px-1 text-left hover:bg-black/5 dark:hover:bg-white/5" onClick={onClick}>
        <ClassIcon cls={m.cls} size={24} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm">
            <span className="font-semibold">{moveLabel(m)}</span>{' '}
            <span className="font-medium" style={{ color: CLASS_META[m.cls].ink }}>
              {CLASS_PHRASE[m.cls]}
            </span>
          </span>
          <span className="block truncate text-xs text-muted">{detail}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
      </button>
    </li>
  )
}

/** Separates the summary's sections: a hairline rule, as on the Stats page, rather than boxes. */
const RULE = 'border-t border-black/10 pt-3 dark:border-white/10'

/** "6… Nf6". In a game that starts with Black to move, that move is 1… and White's first is 2, as in the move list. */
const moveLabel = ({ ply, san, color }: Pick<MoveReview, 'ply' | 'san' | 'color'>) => {
  const blackFirst = (color === 'b') === (ply % 2 === 1)
  return `${Math.ceil((ply + (blackFirst ? 1 : 0)) / 2)}${color === 'w' ? '.' : '…'} ${san}`
}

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

/** "You (Qf6 was best)", "Opponent", "Black (Qc7 was best)". */
function momentDetail(m: MoveReview, myColor: 'w' | 'b' | null): string {
  const who = myColor ? (m.color === myColor ? 'You' : 'Opponent') : m.color === 'w' ? 'White' : 'Black'
  const good = m.cls === 'brilliant' || m.cls === 'great'
  return !good && m.bestSan && m.bestSan !== m.san ? `${who} (${m.bestSan} was best)` : who
}

/**
 * One side: who, how accurate, and the rating it played like. One figure when the game lists the
 * player's rating; a range when accuracy is all there is to go on.
 */
function PlayerTile({ game, side, summary }: { game: GameRecord; side: 'w' | 'b'; summary: Summary }) {
  const color = side === 'w' ? 'white' : 'black'
  const player: Player = game[color]
  const you = game.userColor === color
  const profile = usePlayerProfile(playerPlatform(game, color), player.name)
  const accuracy = summary.accuracy[color]
  const rating = playedLike(summary, color, player.rating)
  const quiet = side === 'w' ? 'text-stone-600' : 'text-stone-300'
  return (
    <div
      className={`min-w-0 rounded-lg p-2.5 text-center ring-1 ${
        side === 'w' ? 'bg-white text-stone-900 ring-black/15' : 'bg-[var(--black-side)] text-white ring-black/15 dark:ring-white/20'
      }`}
    >
      <div className="truncate text-sm font-semibold" title={player.name}>
        {you ? 'You' : player.name}
      </div>
      <div className="my-1 flex items-center justify-center gap-2.5">
        <PlayerAvatar src={profile.avatar} name={player.name} side={side} initial className="h-14 w-14 rounded-md text-2xl" />
        <span className="font-display text-3xl tabular-nums">{accuracy === null ? '–' : accuracy.toFixed(1)}</span>
      </div>
      <div
        className={`truncate text-xs ${quiet}`}
        title="Accuracy, and the rating this game was played like: a rough guide, not an official rating"
      >
        {rating ? `accuracy, like ${formatGameRating(rating)}` : 'accuracy'}
      </div>
    </div>
  )
}

function PhaseCell({ value }: { value: number | null }) {
  if (value === null) return <div className="text-center text-muted">–</div>
  const grade = phaseGrade(value)
  return (
    <div className="flex justify-center" title={`${value.toFixed(0)}% accuracy (${CLASS_META[grade].label.toLowerCase()})`}>
      <ClassIcon cls={grade} size={24} />
    </div>
  )
}
