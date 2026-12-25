import { useState } from 'react'

/**
 * The player's profile picture, or a plain tile in their colour (with their
 * initial, when `initial` is set) until it loads or when they have none. Without
 * a `side` the tile is grey, with their initial. The size and shape come from `className`, so it doesn't jump when the picture arrives.
 */
export function PlayerAvatar(props: { src?: string; name: string; side?: 'w' | 'b'; className: string; initial?: boolean }) {
  const [failed, setFailed] = useState<string>()
  const swatch = !props.side ? 'bg-black/10 text-muted dark:bg-white/10' : props.side === 'w' ? 'bg-white text-stone-900' : 'bg-stone-800 text-white'
  if (props.src && props.src !== failed)
    return (
      <img
        loading="lazy"
        src={props.src}
        alt=""
        crossOrigin="anonymous"
        className={`shrink-0 object-cover ring-1 ring-black/20 ${swatch} ${props.className}`}
        onError={() => setFailed(props.src)}
      />
    )
  return (
    <span className={`flex shrink-0 items-center justify-center font-bold ${props.side ? 'ring-1 ring-black/20' : ''} ${swatch} ${props.className}`} aria-hidden>
      {(props.initial || !props.side) && props.name.slice(0, 1).toUpperCase()}
    </span>
  )
}
