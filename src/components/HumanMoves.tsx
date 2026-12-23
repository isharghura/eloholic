import { useState } from 'react'
import type { MoveClass } from '../analysis/types'
import { useMaia, useMaiaStatus } from '../maia/client'
import { MAIA_MODELS } from '../maia/models'
import { useSettings } from '../settings'
import { CLASS_META } from './classMeta'

const PRESETS = [1100, 1500, 1900]

export interface HumanMovesProps {
  /** Position on the board. */
  fen: string
  /** Players' ratings from the game, if known. */
  ratings: { w?: number; b?: number }
  /** The engine's best move in the current position (UCI). */
  engineBest?: string
  /** The move played next in the game from this position (UCI). */
  nextPlayed?: string
  /** The mainline move that led here, to say how human it was. */
  last?: { fenBefore: string; uci: string; san: string; cls?: MoveClass; bestUci?: string; bestSan?: string }
  onHover: (uci: string | null) => void
  /** The move whose arrow is showing, if it was picked by a tap. */
  selected?: string | null
}

const pct = (p: number) => `${p < 0.01 && p > 0 ? '<1' : Math.round(p * 100)}%`

/** What players of a given rating would play here, from Maia-3. */
export function HumanMoves(props: HumanMovesProps) {
  const model = useSettings((s) => s.maiaModel)
  const fallback = useSettings((s) => s.maiaRating)
  const status = useMaiaStatus()
  const hasGameRatings = !!(props.ratings.w && props.ratings.b)
  const [choice, setChoice] = useState<'game' | number>(hasGameRatings ? 'game' : fallback)
  const [custom, setCustom] = useState(fallback)

  const turn = props.fen.split(' ')[1] as 'w' | 'b'
  const rating = (side: 'w' | 'b') => (choice === 'game' ? (props.ratings[side] ?? fallback) : choice)
  const other = (side: 'w' | 'b') => (side === 'w' ? 'b' : 'w')
  const lastSide = props.last ? other(turn) : null
  const items = [
    { fen: props.fen, eloSelf: rating(turn), eloOppo: rating(other(turn)) },
    ...(props.last && lastSide ? [{ fen: props.last.fenBefore, eloSelf: rating(lastSide), eloOppo: rating(turn) }] : []),
  ]
  const { predictions, error } = useMaia(model, items)
  const here = predictions?.[0]
  const before = predictions?.[1]
  const label = (r: number) => `${r}-rated players`

  const progress = status.status === 'downloading' && status.progress
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-1">
        {hasGameRatings && (
          <Chip active={choice === 'game'} onClick={() => setChoice('game')} title="Each side at their rating in this game">
            Game ratings
          </Chip>
        )}
        {PRESETS.map((r) => (
          <Chip key={r} active={choice === r} onClick={() => setChoice(r)}>
            {r}
          </Chip>
        ))}
        <input
          type="number"
          min={600}
          max={2800}
          step={100}
          aria-label="Custom rating"
          className={`input w-20 px-2 py-0.5 text-xs ${typeof choice === 'number' && !PRESETS.includes(choice) ? 'ring-1 ring-accent' : ''}`}
          value={custom}
          onChange={(e) => {
            const r = Math.max(600, Math.min(2800, Number(e.target.value) || 1500))
            setCustom(r)
            setChoice(r)
          }}
        />
      </div>

      {(status.status === 'loading' || progress) && !predictions && (
        <div className="space-y-1">
          <div className="text-xs text-muted">
            {progress
              ? `Downloading ${MAIA_MODELS[model].label}… ${(progress.loaded / 1e6).toFixed(1)} / ${(progress.total / 1e6).toFixed(1)} MB (once)`
              : `Loading ${MAIA_MODELS[model].label}…`}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
            <div
              className="h-full bg-[#8557c4] transition-all"
              style={{ width: progress ? `${(progress.loaded / progress.total) * 100}%` : '15%' }}
            />
          </div>
        </div>
      )}
      {(error || status.error) && <div className="text-xs text-[var(--ink-blunder)]">Maia: {error ?? status.error}</div>}

      {props.last && before && lastSide && (
        <LastMoveNote last={props.last} probs={before.moves} who={label(rating(lastSide))} />
      )}

      {here && (
        <>
          <div className="space-y-0.5" onPointerLeave={(e) => e.pointerType === 'mouse' && props.onHover(null)}>
            {here.moves.slice(0, 4).map((m) => (
              <div
                key={m.uci}
                role="button"
                className={`grid cursor-default grid-cols-[3.5rem_1fr_2.5rem] items-center gap-2 rounded px-1 py-1 hover:bg-black/5 sm:py-0.5 dark:hover:bg-white/5 ${props.selected === m.uci ? 'bg-black/5 dark:bg-white/5' : ''}`}
                onPointerEnter={(e) => e.pointerType === 'mouse' && props.onHover(m.uci)}
                // Touch has no hover: a tap shows the arrow, a second tap hides it.
                onPointerDown={(e) => e.pointerType !== 'mouse' && props.onHover(props.selected === m.uci ? null : m.uci)}
              >
                <span className="font-mono text-[13px] font-semibold">{m.san}</span>
                <span className="flex items-center gap-1.5">
                  <span className="h-1.5 rounded-full bg-[#8557c4]" style={{ width: `${Math.max(2, m.p * 100)}%` }} />
                  {m.uci === props.engineBest && <Tag>engine best</Tag>}
                  {m.uci === props.nextPlayed && <Tag>played</Tag>}
                </span>
                <span className="text-right text-xs tabular-nums text-muted">{pct(m.p)}</span>
              </div>
            ))}
          </div>
          <div className="text-xs text-muted">
            {label(rating(turn))} with {turn === 'w' ? 'White' : 'Black'} score {pct(here.wdl.win + here.wdl.draw / 2)} from here (win{' '}
            {pct(here.wdl.win)} · draw {pct(here.wdl.draw)} · loss {pct(here.wdl.loss)}).
          </div>
        </>
      )}
    </div>
  )
}

function LastMoveNote({ last, probs, who }: { last: NonNullable<HumanMovesProps['last']>; probs: { uci: string; p: number; san: string }[]; who: string }) {
  const played = probs.find((m) => m.uci === last.uci)?.p ?? 0
  const best = last.bestUci && last.bestUci !== last.uci ? probs.find((m) => m.uci === last.bestUci) : undefined
  const cls = last.cls ? CLASS_META[last.cls] : undefined
  return (
    <div className="rounded-md bg-[#8557c4]/10 px-2 py-1.5 text-xs leading-relaxed">
      <b>{pct(played)}</b> of {who} would play <b>{last.san}</b>
      {cls && <span style={{ color: cls.ink }}> ({cls.label.toLowerCase()})</span>} there.
      {best && (
        <>
          {' '}
          The best move, <b>{last.bestSan ?? best.san}</b>, is found by <b>{pct(best.p)}</b>.
        </>
      )}
    </div>
  )
}

function Chip(props: { active: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      title={props.title}
      onClick={props.onClick}
      className={`chip ${props.active ? 'bg-[#8557c4] text-white' : 'bg-black/5 dark:bg-white/5'}`}
    >
      {props.children}
    </button>
  )
}

const Tag = ({ children }: { children: React.ReactNode }) => (
  <span className="whitespace-nowrap rounded bg-black/5 px-1 text-[10px] text-muted dark:bg-white/10">{children}</span>
)
