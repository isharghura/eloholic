import { useOpening } from '../openings/useOpening'

/** "C50 · Italian Game: Blackburne-Kostić Gambit" for the positions so far, or nothing. */
/** `reserve` keeps the line's height before an opening is known, so what's below doesn't jump when one is. */
export function OpeningName({ fens, className = '', reserve = false }: { fens: readonly string[]; className?: string; reserve?: boolean }) {
  const opening = useOpening(fens)
  if (!opening) return reserve ? <div className={`h-4 ${className}`} aria-hidden /> : null
  return (
    <div className={`truncate text-xs text-stone-500 ${className}`} title={`${opening.eco} · ${opening.name}`} data-testid="opening-name">
      <span className="font-semibold tabular-nums">{opening.eco}</span> · {opening.name}
    </div>
  )
}
