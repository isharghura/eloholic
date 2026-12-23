import { useState } from 'react'
import { useSettings } from '../settings'
import { score, total, type Wdl } from '../stats/compute'

// Visual building blocks for the Stats page. Win / draw / loss is a diverging
// scale (green ↔ neutral grey ↔ red), always shipped with text or a tooltip so
// colour is never the only cue.

/** Win/draw/loss ring with the score in the middle; 2px gaps between segments. */
export function WdlDonut({ w, size = 112, label }: { w: Wdl; size?: number; label?: string }) {
  const t = total(w)
  const r = size / 2 - 8
  const c = 2 * Math.PI * r
  const gap = t > 0 && [w.win, w.draw, w.loss].filter((x) => x > 0).length > 1 ? 3 : 0
  let offset = 0
  const segs = (['win', 'draw', 'loss'] as const)
    .filter((k) => w[k] > 0)
    .map((k) => {
      const len = (w[k] / t) * c
      const seg = { k, dash: Math.max(0, len - gap), offset }
      offset += len
      return seg
    })
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`${w.win} wins · ${w.draw} draws · ${w.loss} losses`}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--chart-grid)" strokeWidth="10" />
        {segs.map((s) => (
          <circle
            key={s.k}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`var(--${s.k})`}
            strokeWidth="10"
            strokeDasharray={`${s.dash} ${c}`}
            strokeDashoffset={-s.offset}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-tight">
        <span className={`font-bold tabular-nums ${size < 72 ? 'text-xs' : 'text-xl'}`}>{t ? `${score(w).toFixed(0)}%` : '–'}</span>
        {label && <span className="text-[11px] text-muted">{label}</span>}
      </div>
    </div>
  )
}

/** Last results as coloured letters, oldest first. */
export function ResultStrip({ results }: { results: ('win' | 'draw' | 'loss')[] }) {
  return (
    <span className="font-mono text-xs font-semibold tracking-[0.15em]" aria-label={`Last ${results.length} results`}>
      {results.map((r, i) => (
        <span key={i} style={{ color: `var(--chip-${r}-ink)` }} title={r}>
          {r[0].toUpperCase()}
        </span>
      ))}
    </span>
  )
}

/** A static board thumbnail from a FEN, in the user's board colours and piece set. */
export function MiniBoard({ fen, size = 44, orientation = 'white', arrow }: { fen: string; size?: number; orientation?: 'white' | 'black'; arrow?: string }) {
  const pieceSet = useSettings((s) => s.pieceSet)
  const rows = fen.split(' ')[0].split('/')
  const squares: { x: number; y: number; piece?: string }[] = []
  rows.forEach((row, r) => {
    let f = 0
    for (const ch of row) {
      if (/\d/.test(ch)) {
        for (let k = 0; k < Number(ch); k++) squares.push({ x: f++, y: r })
      } else squares.push({ x: f++, y: r, piece: ch })
    }
  })
  const flip = orientation === 'black'
  return (
    <svg width={size} height={size} viewBox="0 0 8 8" className="shrink-0 rounded-[3px]" aria-hidden>
      {squares.map(({ x, y, piece }) => {
        const px = flip ? 7 - x : x
        const py = flip ? 7 - y : y
        return (
          <g key={`${x}${y}`}>
            <rect x={px} y={py} width="1" height="1" fill={(x + y) % 2 ? 'var(--board-dark)' : 'var(--board-light)'} />
            {piece && (
              <image href={`/pieces/${pieceSet}/${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toUpperCase()}.svg`} x={px} y={py} width="1" height="1" />
            )}
          </g>
        )
      })}
      {arrow && <MoveArrow uci={arrow} flip={flip} />}
    </svg>
  )
}

/** A move arrow (UCI) on an 8×8 viewBox. */
function MoveArrow({ uci, flip }: { uci: string; flip: boolean }) {
  const at = (sq: string) => {
    const x = 'abcdefgh'.indexOf(sq[0]) + 0.5
    const y = 8 - Number(sq[1]) + 0.5
    return flip ? [8 - x, 8 - y] : [x, y]
  }
  const [x1, y1] = at(uci.slice(0, 2))
  const [x2, y2] = at(uci.slice(2, 4))
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ex = x2 - ((x2 - x1) / len) * 0.3
  const ey = y2 - ((y2 - y1) / len) * 0.3
  return (
    <g opacity={0.85}>
      <defs>
        <marker id="mini-arrow" markerWidth="3" markerHeight="3" refX="1.2" refY="1.5" orient="auto">
          <path d="M0,0 L3,1.5 L0,3 Z" fill="#76a03a" />
        </marker>
      </defs>
      <line x1={x1} y1={y1} x2={ex} y2={ey} stroke="#76a03a" strokeWidth={0.22} strokeLinecap="round" markerEnd="url(#mini-arrow)" />
    </g>
  )
}

/** Mix two hex colours. */
function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  return `rgb(${pa.map((x, i) => Math.round(x + (pb[i] - x) * t)).join(',')})`
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MIN_CELL_GAMES = 3

/** Hours to a column: enough games in each to mean something. */
const BLOCK = 3
const hourLabel = (h: number) => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`

/**
 * Score by weekday and time of day: a diverging scale from the loss colour through grey
 * (50%) to the win colour. Cells with too few games stay empty.
 */
export function ScoreHeatmap({ grid, dark }: { grid: Wdl[][]; dark: boolean }) {
  const [hover, setHover] = useState<{ day: number; hour: number } | null>(null)
  const ends = dark ? { win: '#72a742', mid: '#5c5853', loss: '#e0605b' } : { win: '#6f9e3f', mid: '#c9c4bf', loss: '#a62f2b' }
  const fill = (w: Wdl) => {
    const s = score(w) / 100
    return s >= 0.5 ? mix(ends.mid, ends.win, Math.min(1, (s - 0.5) * 2.5)) : mix(ends.mid, ends.loss, Math.min(1, (0.5 - s) * 2.5))
  }
  const block = (day: number, hour: number) =>
    grid[day].slice(hour, hour + BLOCK).reduce((a, b) => ({ win: a.win + b.win, draw: a.draw + b.draw, loss: a.loss + b.loss }), { win: 0, draw: 0, loss: 0 })
  const h = hover ? block(hover.day, hover.hour) : null
  const hours = Array.from({ length: 24 / BLOCK }, (_, i) => i * BLOCK)
  // Monday first.
  const days = [1, 2, 3, 4, 5, 6, 0]
  return (
    <div>
      <div className="grid grid-cols-[2.5rem_repeat(8,minmax(0,1fr))] gap-[2px]" onMouseLeave={() => setHover(null)}>
        {days.map((day) => (
          <div key={day} className="contents">
            <div className="text-xs leading-6 text-muted">{WEEKDAY_SHORT[day]}</div>
            {hours.map((hour) => {
              const w = block(day, hour)
              const on = hover?.day === day && hover.hour === hour
              return (
                <button
                  key={hour}
                  onMouseEnter={() => setHover({ day, hour })}
                  onFocus={() => setHover({ day, hour })}
                  onClick={() => setHover({ day, hour })}
                  aria-label={`${WEEKDAY_SHORT[day]} ${hourLabel(hour)}: ${total(w) ? `${score(w).toFixed(0)}% of ${total(w)}` : 'no games'}`}
                  className={`h-6 rounded-[3px] ${on ? 'ring-2 ring-stone-900 dark:ring-white' : ''}`}
                  style={{ background: total(w) >= MIN_CELL_GAMES ? fill(w) : 'var(--chart-grid)' }}
                />
              )
            })}
          </div>
        ))}
        <div />
        {hours.map((hour) => (
          <div key={hour} className="text-xs text-muted">
            {hourLabel(hour)}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 text-sm text-muted">
        <span className="min-w-0 truncate tabular-nums">
          {hover && h
            ? `${WEEKDAY_SHORT[hover.day]} ${hourLabel(hover.hour)} to ${hourLabel(hover.hour + BLOCK)}: ${total(h) ? `${score(h).toFixed(0)}% of ${total(h)} games` : 'no games'}`
            : 'Pick a square for its score.'}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-xs">
          Lose
          <span className="h-2.5 w-16 rounded-sm" style={{ background: `linear-gradient(90deg, ${ends.loss}, ${ends.mid}, ${ends.win})` }} />
          Win
        </span>
      </div>
    </div>
  )
}
