import { winPercent } from '../analysis/winChance'
import { formatEval } from '../lib/format'

/** Vertical bar showing White's share; flips with the board. */
export function EvalBar({ score, orientation }: { score?: { cp?: number; mate?: number }; orientation: 'white' | 'black' }) {
  const white = score ? winPercent(score) : 50
  const label = formatEval(score)
  const whiteAhead = white >= 50
  const flipped = orientation === 'black'
  return (
    <div className="relative h-full w-5 shrink-0 overflow-hidden rounded-sm bg-[var(--black-side)] ring-1 ring-inset ring-black/20 sm:w-7 dark:ring-0">
      {/* Scaled rather than resized, so the animation runs on the compositor instead of laying out every frame. */}
      <div
        className="absolute inset-0 bg-white transition-transform duration-500 ease-out will-change-transform"
        style={{ transform: `scaleY(${white / 100})`, transformOrigin: flipped ? 'top' : 'bottom' }}
      />
      {label && (
        <div
          className={`absolute inset-x-0 text-center text-[9px] font-bold tracking-tighter sm:text-[10px] sm:tracking-normal ${whiteAhead ? 'text-stone-800' : 'text-stone-100'}`}
          style={whiteAhead !== flipped ? { bottom: 4 } : { top: 4 }}
        >
          {/* Which end it sits at already says who is ahead, so the sign only costs width. */}
          {label.replace(/^[+-]/, '')}
        </div>
      )}
    </div>
  )
}
