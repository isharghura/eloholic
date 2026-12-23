import { memo } from 'react'
import type { MoveReview } from '../analysis/types'
import { CLASS_META } from './classMeta'

const MARKED = new Set(['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'])
const W = 600
const H = 90

/** White's win% across the game; click to jump to a move. */
export const EvalGraph = memo(function EvalGraph(props: { whiteWin: number[]; moves: MoveReview[]; ply: number; onSelect: (ply: number) => void }) {
  const { whiteWin, moves, ply } = props
  const n = Math.max(1, whiteWin.length - 1)
  const x = (i: number) => (i / n) * W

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
      <Curve whiteWin={whiteWin} moves={moves} />
      <line x1={x(ply)} x2={x(ply)} y1="0" y2={H} style={{ stroke: 'var(--accent)' }} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
})

/** The curve and move markers: they only change with the evals, not with the current move. */
const Curve = memo(function Curve({ whiteWin, moves }: { whiteWin: number[]; moves: MoveReview[] }) {
  const n = Math.max(1, whiteWin.length - 1)
  const x = (i: number) => (i / n) * W
  const y = (w: number) => H - (w / 100) * H
  const points = whiteWin.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ')
  return (
    <>
      <polygon points={`0,${H} ${points} ${W},${H}`} fill="#f1f1ee" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#888" strokeWidth="0.6" strokeDasharray="3 3" />
      {moves.map((m) =>
        MARKED.has(m.cls) ? (
          <circle
            key={m.ply}
            cx={x(m.ply)}
            cy={y(whiteWin[m.ply] ?? 50)}
            r="3.5"
            fill={CLASS_META[m.cls].color}
            stroke="#fff"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ) : null,
      )}
    </>
  )
})
