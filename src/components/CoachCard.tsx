import type { MoveReview } from '../analysis/types'
import { ClassIcon } from './ClassIcon'
import { CLASS_META } from './classMeta'
import { VERDICT } from './verdicts'

export function CoachCard({ review }: { review: MoveReview }) {
  const meta = CLASS_META[review.cls]
  // Plain notes ("Nf3 is a book move.") only repeat the headline; reviews saved before
  // book notes named the opening still have them.
  const restates = [`${review.san} is ${VERDICT[review.cls]}.`, `${review.san} is the best move.`, `${review.san} is a good move.`].includes(review.coach)
  return (
    <div className="flex gap-3 rounded-lg p-3" style={{ background: `${meta.color}22` }}>
      <ClassIcon cls={review.cls} size={28} />
      <div className="min-w-0 text-sm">
        <div className="font-semibold" style={{ color: meta.ink }}>
          {review.san} is {VERDICT[review.cls]}
        </div>
        {!restates && <div className="text-stone-600 dark:text-stone-300">{review.coach}</div>}
      </div>
    </div>
  )
}
