import type { PieceSymbol } from 'chess.js'
import { PIECE_NAME } from '../lib/chess'

/** How wide each piece's shape is, against its height. */
const WIDTH: Partial<Record<PieceSymbol, number>> = { p: 0.68, n: 0.92, b: 0.94, r: 0.82, q: 1.06 }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The pieces a player has captured, with "+5" when they're ahead on material. Shapes in the text
 * colour rather than the board's pieces, whose black ones can't be seen on a dark page.
 * The height comes from `className` and stays when there's nothing to show.
 */
export function CapturedPieces(props: { pieces: PieceSymbol[]; lead: number; className: string }) {
  const kinds = [...new Set(props.pieces)]
  const label = [
    kinds.length > 0 && `Captured ${kinds.map((k) => plural(props.pieces.filter((p) => p === k).length, PIECE_NAME[k])).join(', ')}`,
    props.lead > 0 && `Ahead by ${plural(props.lead, 'point')}`,
  ]
    .filter(Boolean)
    .join('. ')
  return (
    <div className={`flex shrink-0 items-center gap-1 text-muted ${props.className}`} {...(label && { role: 'img', 'aria-label': label, title: label })}>
      {kinds.map((k) => (
        <span key={k} className="flex h-full">
          {props.pieces
            .filter((p) => p === k)
            .map((_, i) => (
              <span
                key={i}
                className="h-full bg-current"
                // Larger than its box, to cut off the margin the picture has around the piece.
                style={{ aspectRatio: WIDTH[k], mask: `url(/pieces/cburnett/w${k.toUpperCase()}.svg) center / auto 125% no-repeat` }}
              />
            ))}
        </span>
      ))}
      {props.lead > 0 && <span className="text-xs leading-none font-semibold tabular-nums">+{props.lead}</span>}
    </div>
  )
}
