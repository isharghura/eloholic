import { Pause, Play, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatGameRating, type GameRating } from '../analysis/accuracy'
import { RETRY_STOP_CLASSES, whyBest, type RetryVerdict } from '../analysis/guided'
import type { MoveReview } from '../analysis/types'
import { colorName } from '../lib/chess'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { CoachCard } from './CoachCard'
import { VERDICT } from './verdicts'

/** What the guided review (or a retry drill) is showing. */
export type GuideView =
  | { kind: 'playing'; review?: MoveReview }
  | { kind: 'paused'; review?: MoveReview }
  | { kind: 'stop'; review: MoveReview; showingWhy: boolean }
  | { kind: 'ask'; target: MoveReview; hinted: boolean }
  | { kind: 'grading'; san: string }
  | { kind: 'graded'; target: MoveReview; tried: MoveReview; verdict: RetryVerdict; reason: string; reply?: string; evals?: [string, string] }
  | { kind: 'shown'; target: MoveReview }
  /** A move you played into the line on the board, off its course; worth retrying if it's an inaccuracy or worse. */
  | { kind: 'lineMove'; review: MoveReview; canRetry: boolean }
  | { kind: 'done'; players: { name: string; you: boolean; accuracy: number | null; playedLike: GameRating | null }[] }

export interface GuideActions {
  onPlay: () => void
  onPause: () => void
  onRetry: () => void
  onBest: () => void
  /** Marks the piece that makes the best move. */
  onHint: () => void
  onShowWhy: () => void
  onTryAgain: () => void
  onContinue: () => void
  onSummary: () => void
  /** Goes over the moves you got wrong, when there are any. */
  onRetryMistakes?: () => void
  onExit: () => void
  /** Plays the line on the board (found, best or why) a move at a time, or pauses it. */
  onPlayLine: () => void
  /** Takes back the move you played into the line, to try that move again. */
  onRetryLineMove: () => void
}

/** A line on the board to play through: whether it's playing, and whether it has reached its end. */
export interface LineState {
  playing: boolean
  atEnd: boolean
}

type GuideProps = { view: GuideView; title: string; continueLabel?: string; line?: LineState; onNextGame?: () => void } & GuideActions

/** The guided review in one box: what the move was, then what to do about it. Desktop's side panel uses this. */
export function GuidedPanel(props: GuideProps) {
  // While it plays, the button goes above the move's note, whose length changes every move, so it stays put.
  const buttonsFirst = props.view.kind === 'playing' || props.view.kind === 'paused'
  return (
    <div className="space-y-3 rounded-lg bg-black/5 p-3 dark:bg-white/5" data-testid="guided-panel">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-medium">{props.title}</span>
        <button className="underline" onClick={props.onExit}>
          Exit
        </button>
      </div>
      {buttonsFirst && <GuidedActions {...props} />}
      <GuidedBody view={props.view} />
      {!buttonsFirst && <GuidedActions {...props} />}
    </div>
  )
}

/** What the guided review says about the move. On phones it sits under the board, its buttons in the footer. */
export function GuidedBody({ view }: { view: GuideView }) {
  switch (view.kind) {
    case 'playing':
    case 'paused':
      return view.review ? <CoachCard review={view.review} /> : null
    case 'stop':
      return <CoachCard review={view.review} />
    case 'ask':
      return (
        <div className="text-sm">
          You played <b>{view.target.san}</b> here ({CLASS_META[view.target.cls].label.toLowerCase()}). Find a better move for{' '}
          {colorName(view.target.color)}.
        </div>
      )
    case 'grading':
      return (
        <div className="flex items-center gap-2 text-sm">
          <span className="h-5 w-5 animate-pulse rounded-full bg-black/15 dark:bg-white/20" aria-hidden />
          Grading <b>{view.san}</b>…
        </div>
      )
    case 'graded': {
      const evals = view.evals && (
        <span className="text-xs whitespace-nowrap tabular-nums text-muted">
          {' '}
          {view.evals[0]} → {view.evals[1]}
        </span>
      )
      // The reason often names the reply already: "allows d5, which threatens the bishop on c4".
      const reply = view.reply && !view.reason.split(/[ ,.]+/).includes(view.reply) ? view.reply : undefined
      // Found the engine's own move: say what it does.
      const why = view.tried.uci === view.target.bestUci && whyBest(view.target.coach, view.target.bestSan).replace(', which ', '')
      return (
        <div className="flex gap-3 rounded-lg p-3 short:py-1.5" style={{ background: `${CLASS_META[view.tried.cls].color}22` }}>
          <ClassIcon cls={view.tried.cls} size={28} />
          <div className="min-w-0 text-sm">
            <div className="font-semibold" style={{ color: CLASS_META[view.tried.cls].ink }}>
              {view.verdict === 'solved' ? 'Correct! ' : view.verdict === 'close' ? 'Close. ' : ''}
              {view.tried.san} is {VERDICT[view.tried.cls]}
              {view.verdict === 'close' ? ', but there’s better' : ''}
            </div>
            {view.verdict !== 'solved' && (
              <>
                {view.reason && <div className="text-stone-600 dark:text-stone-300">{view.reason}</div>}
                {reply && <div className="text-stone-600 dark:text-stone-300">The reply: {reply}.{evals}</div>}
              </>
            )}
            {view.verdict === 'solved' && why && <div className="text-stone-600 dark:text-stone-300">It {why}.</div>}
            {!reply && evals && <div>{evals}</div>}
          </div>
        </div>
      )
    }
    case 'lineMove':
      return <CoachCard review={view.review} />
    case 'shown':
      return (
        <div className="text-sm">
          The best move was <b>{view.target.bestSan}</b>
          {whyBest(view.target.coach, view.target.bestSan)}.
        </div>
      )
    case 'done':
      return (
        <div className="space-y-0.5 text-sm">
          <div className="font-display text-base">Review done</div>
          {view.players.map((p, i) => (
            <div key={i} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate">{p.you ? 'You' : p.name}</span>
              {p.playedLike && <span className="text-xs whitespace-nowrap text-muted">played like {formatGameRating(p.playedLike)}</span>}
              <b className="w-12 text-right tabular-nums">{p.accuracy === null ? '–' : p.accuracy.toFixed(1)}</b>
            </div>
          ))}
        </div>
      )
  }
}

/** The guided review's buttons for the view it's on. `compact`: the phone footer, where Try again is an icon to leave room for a back button. */
export function GuidedActions(props: GuideProps & { compact?: boolean }) {
  const { view } = props
  const tryAgain = props.compact ? (
    <button className="btn-ghost flex-none px-3" onClick={props.onTryAgain} aria-label="Try again" title="Try again">
      <RotateCcw className="h-4 w-4" aria-hidden />
    </button>
  ) : (
    <button className="btn-ghost flex-1" onClick={props.onTryAgain}>
      Try again
    </button>
  )
  const next = props.continueLabel ?? 'Continue'
  const onward = (
    <button className="btn-primary flex-1" onClick={props.onContinue} title={`${next} (Enter)`}>
      {next}
    </button>
  )
  switch (view.kind) {
    case 'playing':
    case 'paused':
      return (
        <button
          className="btn-ghost flex w-full items-center justify-center gap-1.5"
          onClick={view.kind === 'playing' ? props.onPause : props.onPlay}
          title={view.kind === 'paused' ? 'Play to the next moment (Enter)' : undefined}
        >
          {view.kind === 'playing' ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          {view.kind === 'playing' ? 'Pause' : 'Play to the next moment'}
        </button>
      )
    case 'stop':
      return (
        <Buttons>
          {RETRY_STOP_CLASSES.has(view.review.cls) ? (
            <>
              <button className="btn-ghost flex-1" onClick={props.onRetry}>
                Retry
              </button>
              {view.review.bestUci && (
                <button className="btn-ghost flex-1" onClick={props.onBest}>
                  Best move
                </button>
              )}
            </>
          ) : view.showingWhy ? (
            <LineButton line={props.line} onClick={props.onPlayLine} />
          ) : (
            <button className="btn-ghost flex-1" onClick={props.onShowWhy}>
              Show why
            </button>
          )}
          {onward}
        </Buttons>
      )
    case 'ask':
      return (
        <Buttons>
          {view.target.bestUci && (
            <>
              <button className="btn-ghost flex-1" onClick={props.onHint} disabled={view.hinted}>
                Hint
              </button>
              <button className="btn-ghost flex-1" onClick={props.onBest}>
                Best move
              </button>
            </>
          )}
          {onward}
        </Buttons>
      )
    case 'grading':
      return null
    case 'graded':
      return (
        <Buttons>
          {/* Found it too: worth another go, from the same position. */}
          {tryAgain}
          {/* One of the two, so there are never more than three; redo steps through the line after a miss. */}
          {view.verdict !== 'solved' && view.target.bestUci ? (
            <button className="btn-ghost flex-1" onClick={props.onBest}>
              Best move
            </button>
          ) : (
            <LineButton line={props.line} onClick={props.onPlayLine} />
          )}
          {onward}
        </Buttons>
      )
    case 'shown':
      return (
        <Buttons>
          {tryAgain}
          <LineButton line={props.line} onClick={props.onPlayLine} />
          {onward}
        </Buttons>
      )
    case 'lineMove':
      return (
        <Buttons>
          {view.canRetry && (
            <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5" onClick={props.onRetryLineMove}>
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden />
              Retry
            </button>
          )}
          {onward}
        </Buttons>
      )
    case 'done':
      return (
        <Buttons>
          <button className={`${props.onNextGame || props.onRetryMistakes ? 'btn-ghost' : 'btn-primary'} flex-1`} onClick={props.onSummary}>
            Summary
          </button>
          {props.onNextGame && (
            <button className={`${props.onRetryMistakes ? 'btn-ghost' : 'btn-primary'} flex-1`} onClick={props.onNextGame}>
              Next game
            </button>
          )}
          {props.onRetryMistakes && (
            <button className="btn-primary flex-1" onClick={props.onRetryMistakes}>
              Retry mistakes
            </button>
          )}
        </Buttons>
      )
  }
}

// Labels stay on one line.
const Buttons = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-2 [&>*]:whitespace-nowrap">{children}</div>

/** Plays the line on the board by itself, at the guided review's pace; once it has played, plays it again. */
function LineButton({ line, onClick }: { line?: LineState; onClick: () => void }) {
  if (!line) return null
  const Icon = line.playing ? Pause : line.atEnd ? RotateCcw : Play
  return (
    <button className="btn-ghost flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap" onClick={onClick}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {line.playing ? 'Pause' : line.atEnd ? 'Replay' : 'Play line'}
    </button>
  )
}
