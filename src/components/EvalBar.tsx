import { winPercent } from '../analysis/winChance'
import { formatEval } from '../lib/format'

/**
 * Bar showing White's share; flips with the board. It stands beside the board, or lies under it (`flat`)
 * where there's no room at the side. The player's own end is the bottom one, or the left one.
 */
export function EvalBar({ score, orientation, flat }: { score?: { cp?: number; mate?: number }; orientation: 'white' | 'black'; flat?: boolean }) {
  const white = score ? winPercent(score) : 50
  const label = formatEval(score)
  const whiteAhead = white >= 50
  const flipped = orientation === 'black'
  const ownEnd = whiteAhead !== flipped
  return (
    <div
      className={`relative h-full shrink-0 overflow-hidden rounded-sm bg-[var(--black-side)] ring-1 ring-inset ring-black/20 dark:ring-0 ${flat ? 'w-full' : 'w-5 sm:w-7'}`}
    >
      {/* Scaled rather than resized, so the animation runs on the compositor instead of laying out every frame. */}
      <div
        className="absolute inset-0 bg-white transition-transform duration-500 ease-out will-change-transform"
        style={
          flat
            ? { transform: `scaleX(${white / 100})`, transformOrigin: flipped ? 'right' : 'left' }
            : { transform: `scaleY(${white / 100})`, transformOrigin: flipped ? 'top' : 'bottom' }
        }
      />
      {label && (
        <div
          className={`absolute font-bold ${whiteAhead ? 'text-stone-800' : 'text-stone-100'} ${
            flat ? 'inset-y-0 flex items-center text-[10px]' : 'inset-x-0 text-center text-[9px] tracking-tighter sm:text-[10px] sm:tracking-normal'
          }`}
          style={flat ? (ownEnd ? { left: 6 } : { right: 6 }) : ownEnd ? { bottom: 4 } : { top: 4 }}
        >
          {/* Which end it sits at already says who is ahead, so the sign only costs width. */}
          {label.replace(/^[+-]/, '')}
        </div>
      )}
    </div>
  )
}
