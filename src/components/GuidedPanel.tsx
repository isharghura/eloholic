import { Pause, Play, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatGameRating, gameRating } from '../analysis/accuracy'
import { RETRY_STOP_CLASSES, type RetryVerdict } from '../analysis/guided'
import type { MoveReview } from '../analysis/types'
import { colorName } from '../lib/chess'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { CoachCard, VERDICT } from './CoachCard'

/** What the guided review (or a retry drill) is showing. */
export type GuideView =
  | { kind: 'playing'; review?: MoveReview }
  | { kind: 'paused'; review?: MoveReview }
  | { kind: 'stop'; review: MoveReview; showingWhy: boolean }
  | { kind: 'ask'; target: MoveReview }
  | { kind: 'grading'; san: string }
  | { kind: 'graded'; target: MoveReview; tried: MoveReview; verdict: RetryVerdict; reason: string; reply?: string; evals?: [string, string] }
  | { kind: 'shown'; target: MoveReview }
  | { kind: 'done'; players: { name: string; you: boolean; accuracy: number | null; rating?: number }[] }

export interface GuideActions {
  onPlay: () => void
  onPause: () => void
  onRetry: () => void
  onBest: () => void
  onShowWhy: () => void
  onTryAgain: () => void
  onContinue: () => void
  onSummary: () => void
  onExit: () => void
  /** Plays the line on the board (found, best or why) a move at a time, or pauses it. */
  onPlayLine: () => void
}

/** A line on the board to play through: whether it's playing, and whether it has reached its end. */
export interface LineState {
  playing: boolean
  atEnd: boolean
}

export function GuidedPanel(props: { view: GuideView; title: string; continueLabel?: string; line?: LineState } & GuideActions) {
  const { view } = props
  const next = props.continueLabel ?? 'Continue'
  return (
    <div className="space-y-3 rounded-lg bg-black/5 p-3 dark:bg-white/5" data-testid="guided-panel">
      <div className="flex items-center justify-between text-xs text-stone-500">
        <span className="font-medium">{props.title}</span>
        <button className="underline" onClick={props.onExit}>
          Exit
        </button>
      </div>

      {(view.kind === 'playing' || view.kind === 'paused') && (
        <>
          {/* Above the move's note, whose length changes every move, so the button stays put while it plays. */}
          <button className="btn-ghost flex w-full items-center justify-center gap-1.5" onClick={view.kind === 'playing' ? props.onPause : props.onPlay}>
            {view.kind === 'playing' ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
            {view.kind === 'playing' ? 'Pause' : 'Play to the next moment'}
          </button>
          {view.review && <CoachCard review={view.review} />}
        </>
      )}

      {view.kind === 'stop' && (
        <>
          <CoachCard review={view.review} />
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
            <button className="btn-primary flex-1" onClick={props.onContinue}>
              {next}
            </button>
          </Buttons>
        </>
      )}

      {view.kind === 'ask' && (
        <>
          <div className="text-sm">
            You played <b>{view.target.san}</b> here ({CLASS_META[view.target.cls].label.toLowerCase()}). Find a better move for{' '}
            {colorName(view.target.color)}.
          </div>
          <Buttons>
            {view.target.bestUci && (
              <button className="btn-ghost flex-1" onClick={props.onBest}>
                Best move
              </button>
            )}
            <button className="btn-primary flex-1" onClick={props.onContinue}>
              {next}
            </button>
          </Buttons>
        </>
      )}

      {view.kind === 'grading' && (
        <div className="flex items-center gap-2 text-sm">
          <span className="h-5 w-5 animate-pulse rounded-full bg-black/15 dark:bg-white/20" aria-hidden />
          Grading <b>{view.san}</b>…
        </div>
      )}

      {view.kind === 'graded' && (
        <>
          <div className="flex gap-3 rounded-lg p-3" style={{ background: `${CLASS_META[view.tried.cls].color}22` }}>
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
                  {view.reply && <div className="text-stone-600 dark:text-stone-300">The reply: {view.reply}.</div>}
                </>
              )}
              {view.verdict === 'solved' && <div className="text-stone-600 dark:text-stone-300">Play the line, or step through it with the arrows.</div>}
              {view.evals && (
                <div className="mt-1 text-xs tabular-nums text-stone-500">
                  Eval {view.evals[0]} → {view.evals[1]}
                </div>
              )}
            </div>
          </div>
          <Buttons>
            {/* Found it too: worth another go, from the same position. */}
            <button className="btn-ghost flex-1" onClick={props.onTryAgain}>
              Try again
            </button>
            {view.target.bestUci && view.tried.uci !== view.target.bestUci && (
              <button className="btn-ghost flex-1" onClick={props.onBest}>
                Best move
              </button>
            )}
            {view.verdict === 'solved' && <LineButton line={props.line} onClick={props.onPlayLine} />}
            <button className="btn-primary flex-1" onClick={props.onContinue}>
              {next}
            </button>
          </Buttons>
        </>
      )}

      {view.kind === 'shown' && (
        <>
          <div className="text-sm">
            The best move was <b>{view.target.bestSan}</b>. Play the line, or step through it with the arrows.
          </div>
          <Buttons>
            <button className="btn-ghost flex-1" onClick={props.onTryAgain}>
              Try again
            </button>
            <LineButton line={props.line} onClick={props.onPlayLine} />
            <button className="btn-primary flex-1" onClick={props.onContinue}>
              {next}
            </button>
          </Buttons>
        </>
      )}

      {view.kind === 'done' && (
        <>
          <div className="text-center text-base font-bold">Review done</div>
          <div className="grid grid-cols-2 gap-2 text-center text-sm">
            {view.players.map((p) => {
              const r = p.accuracy === null ? null : gameRating(p.accuracy, p.rating)
              return (
                <div key={p.name} className={`rounded-lg p-2 ${p.you ? 'bg-accent/15' : 'bg-black/5 dark:bg-white/5'}`}>
                  <div className="truncate font-semibold">{p.you ? 'You' : p.name}</div>
                  <div className="text-lg font-extrabold tabular-nums">{p.accuracy === null ? '–' : p.accuracy.toFixed(1)}</div>
                  <div className="text-xs text-stone-500">accuracy</div>
                  {r && <div className="mt-1 text-xs">played like <b className="tabular-nums">{formatGameRating(r)}</b></div>}
                </div>
              )
            })}
          </div>
          <button className="btn-primary w-full" onClick={props.onSummary}>
            Back to summary
          </button>
        </>
      )}
    </div>
  )
}

// Labels stay on one line; on a narrow phone a fourth button goes to a second row.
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
