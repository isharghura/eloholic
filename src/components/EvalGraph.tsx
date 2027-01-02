import { memo } from 'react'
import type { MoveReview } from '../analysis/types'
import { CLASS_META } from './classMeta'

const MARKED = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'])
const W = 600
const H = 90
/**
 * A marked move's dot, in pixels across. The graph is stretched to fit, which would squash a circle,
 * so each dot is a line of no length with round ends, whose width doesn't stretch.
 */
const DOT = 9
/** How far a dot stays from the graph's sides, so none is cut off. */
const EDGE_X = 9
const EDGE_Y = 7
const clamp = (v: number, edge: number, size: number) => Math.max(edge, Math.min(size - edge, v))

/** White's win% across the game; click to jump to a move. */
export const EvalGraph = memo(function EvalGraph(props: { whiteWin: number[]; moves: MoveReview[]; ply: number; onSelect: (ply: number) => void }) {
  const { whiteWin, moves, ply } = props
  const n = Math.max(1, whiteWin.length - 1)
  const x = across(whiteWin)

  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const i = Math.round(((e.clientX - rect.left) / rect.width) * n)
    props.onSelect(Math.max(0, Math.min(n, i)))
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-20 w-full cursor-pointer rounded-md bg-[var(--black-side)]"
      onClick={pick}
    >
      <Curve whiteWin={whiteWin} />
      <line x1={x(ply)} x2={x(ply)} y1="0" y2={H} style={{ stroke: 'var(--accent)' }} strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <Dots whiteWin={whiteWin} moves={moves} />
    </svg>
  )
})

const across = (whiteWin: number[]) => (i: number) => (i / Math.max(1, whiteWin.length - 1)) * W
const down = (win: number) => H - (win / 100) * H

// The curve and the dots only change with the evals, not with the current move, whose line goes between them.
const Curve = memo(function Curve({ whiteWin }: { whiteWin: number[] }) {
  const x = across(whiteWin)
  const points = whiteWin.map((w, i) => `${x(i).toFixed(1)},${down(w).toFixed(1)}`).join(' ')
  return (
    <>
      <polygon points={`0,${H} ${points} ${W},${H}`} fill="#f1f1ee" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#888" strokeWidth="0.6" strokeDasharray="3 3" />
    </>
  )
})

const Dots = memo(function Dots({ whiteWin, moves }: { whiteWin: number[]; moves: MoveReview[] }) {
  const x = across(whiteWin)
  return moves.map((m) => {
    if (!MARKED.has(m.cls)) return null
    const dot = `M${clamp(x(m.ply), EDGE_X, W).toFixed(1)} ${clamp(down(whiteWin[m.ply] ?? 50), EDGE_Y, H).toFixed(1)}h0`
    return (
      <g key={m.ply} strokeLinecap="round">
        <path d={dot} stroke="#fff" strokeWidth={DOT + 2} vectorEffect="non-scaling-stroke" />
        <path d={dot} stroke={CLASS_META[m.cls].color} strokeWidth={DOT} vectorEffect="non-scaling-stroke" />
      </g>
    )
  })
})
