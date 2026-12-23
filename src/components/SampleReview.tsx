import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { Key } from '@lichess-org/chessground/types'
import { parseGame } from '../analysis/reviewGame'
import { SAMPLE_PGN } from '../import/sample'
import { SAMPLE_REVIEW } from '../import/sampleReview'
import { Board } from './board/Board'
import { ClassIcon } from './ClassIcon'
import { CLASS_META, classBadgeSvg } from './classMeta'
import { VERDICT } from './CoachCard'
import { EvalBar } from './EvalBar'
import { NavButton } from './NavButton'

/** Opens on 16. Qb8+, the queen sacrifice that forces mate. */
const START_PLY = 31

/** A real review to step through on the welcome page: board, eval, and what was said about each move. */
export function SampleReview({ action }: { action?: ReactNode }) {
  const parsed = useMemo(() => parseGame(SAMPLE_PGN), [])
  const n = SAMPLE_REVIEW.length
  const [ply, setPly] = useState(START_PLY)
  const go = (p: number) => setPly(Math.max(1, Math.min(n, p)))
  const r = SAMPLE_REVIEW[ply - 1]
  const mv = parsed.moves[ply - 1]
  const number = `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'}`
  return (
    <section aria-label="Example review" className="mx-auto w-full max-w-[30rem] space-y-3">
      <div className="flex gap-1.5">
        <div className="flex">
          <EvalBar score={r.eval} orientation="white" />
        </div>
        <div className="min-w-0 flex-1">
          <Board
            viewOnly
            fen={parsed.fens[ply]}
            orientation="white"
            lastMove={[mv.from, mv.to]}
            shapes={[{ orig: mv.to as Key, customSvg: { html: classBadgeSvg(r.cls), center: 'orig' } }]}
            highlights={new Map([[mv.from, `cls-${r.cls}`], [mv.to, `cls-${r.cls}`]])}
          />
        </div>
      </div>
      <div className="flex min-h-12 items-center gap-3">
        <ClassIcon cls={r.cls} size={30} />
        <div className="min-w-0 flex-1 leading-snug">
          <div className="font-semibold" style={{ color: CLASS_META[r.cls].ink }}>
            {number} {r.san} is {VERDICT[r.cls]}
          </div>
          <div className="truncate text-sm text-muted">Morphy, Paris 1858</div>
        </div>
      </div>
      <div className="flex gap-2">
        <NavButton icon={ChevronLeft} title="Back" onClick={() => go(ply - 1)} repeat />
        <NavButton icon={ChevronRight} title="Forward" onClick={() => go(ply + 1)} repeat />
        <span className="ml-auto flex">{action}</span>
      </div>
    </section>
  )
}
