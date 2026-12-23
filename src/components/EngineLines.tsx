import { memo } from 'react'
import { formatEval } from '../lib/format'
import { uciLineToSan } from '../lib/chess'

const SHOWN_MOVES = 10

/**
 * Lines are redrawn several times a second while the engine thinks, and turning
 * one into SAN replays it with chess.js, so conversions are kept. Most redraws
 * repeat lines already seen: the other lines of a MultiPV set, or the same line
 * at a new depth.
 */
const sanCache = new Map<string, string[]>()
function lineSan(fen: string, pv: string[]): string[] {
  const key = `${fen}|${pv.slice(0, SHOWN_MOVES).join(' ')}`
  let san = sanCache.get(key)
  if (!san) {
    san = uciLineToSan(fen, pv, SHOWN_MOVES)
    if (sanCache.size >= 500) sanCache.clear()
    sanCache.set(key, san)
  }
  return san
}

export interface DisplayLine {
  cp?: number
  mate?: number
  pv: string[]
}

/** Engine lines with White-POV scores; click a line to play it out. */
export const EngineLines = memo(function EngineLines(props: {
  fen: string
  lines: DisplayLine[]
  depth?: number
  running?: boolean
  label?: string
  /** Just the best line, without the header. */
  compact?: boolean
  onPlayLine?: (pv: string[]) => void
}) {
  return (
    <div className="space-y-1">
      {!props.compact && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{props.label ?? 'Engine'}</span>
          <span>
            {props.depth ? `depth ${props.depth}` : ''}
            {props.running && <span className="ml-2 inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />}
          </span>
        </div>
      )}
      {props.lines.length === 0 && <div className="text-xs text-muted">Thinking…</div>}
      {(props.compact ? props.lines.slice(0, 1) : props.lines).map((l, i) => {
        const san = lineSan(props.fen, l.pv)
        const moveNo = Number(props.fen.split(' ')[5] || 1)
        const blackFirst = props.fen.split(' ')[1] === 'b'
        return (
          <button
            key={i}
            onClick={() => props.onPlayLine?.(l.pv)}
            className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left hover:bg-black/5 dark:hover:bg-white/5"
          >
            <span
              className={`w-12 shrink-0 rounded px-1 text-center font-mono text-xs font-bold ${
                (l.mate ?? l.cp ?? 0) >= 0 ? 'bg-stone-100 text-stone-900' : 'bg-[var(--black-side)] text-stone-100'
              }`}
            >
              {formatEval(l)}
            </span>
            <span className="truncate font-mono text-xs text-stone-600 dark:text-stone-300">
              {san
                .map((s, j) => {
                  const ply = j + (blackFirst ? 1 : 0)
                  const n = moveNo + Math.floor(ply / 2)
                  if (j === 0 && blackFirst) return `${n}… ${s}`
                  return ply % 2 === 0 ? `${n}. ${s}` : s
                })
                .join(' ')}
            </span>
          </button>
        )
      })}
    </div>
  )
})
