import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Config } from '@lichess-org/chessground/config'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../lib/motion'
import { useSettings } from '../../settings'

export type Promotion = 'q' | 'r' | 'b' | 'n'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  lastMove?: [string, string]
  check?: boolean
  /** Legal moves when the user may move, keyed by origin square. */
  dests?: Map<string, string[]>
  turnColor?: 'white' | 'black'
  onMove?: (from: string, to: string, promotion?: Promotion) => void
  shapes?: DrawShape[]
  /** Extra CSS classes per square (e.g. classification tint on the last move). */
  highlights?: Map<string, string>
  /** Only to look at. A swipe over it then scrolls the page, which a board otherwise keeps to itself. */
  viewOnly?: boolean
}

const BRUSHES = {
  best: { key: 'best', color: '#4a9fd8', opacity: 0.8, lineWidth: 12 },
  alt: { key: 'alt', color: '#4a9fd8', opacity: 0.45, lineWidth: 9 },
  played: { key: 'played', color: '#e6912c', opacity: 0.7, lineWidth: 10 },
  good: { key: 'good', color: '#76a03a', opacity: 0.8, lineWidth: 12 },
  human: { key: 'human', color: '#9b6fd6', opacity: 0.85, lineWidth: 11 },
  // The coach's drawings.
  'coach-green': { key: 'coach-green', color: '#5f9a2e', opacity: 0.9, lineWidth: 11 },
  'coach-red': { key: 'coach-red', color: '#d64541', opacity: 0.9, lineWidth: 11 },
  'coach-blue': { key: 'coach-blue', color: '#3b82d6', opacity: 0.9, lineWidth: 11 },
  'coach-yellow': { key: 'coach-yellow', color: '#e0a92a', opacity: 0.95, lineWidth: 11 },
  'coach-purple': { key: 'coach-purple', color: '#9b6fd6', opacity: 0.9, lineWidth: 11 },
}

export function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null)
  const api = useRef<Api | null>(null)
  const onMove = useRef(props.onMove)
  onMove.current = props.onMove
  /** What the board was last set to, and whether a drag has moved it on since. */
  const last = useRef<{ deps: unknown[] } | null>(null)
  const dirty = useRef(false)
  const coordinates = useSettings((s) => s.coordinates)
  const chosenMs = useSettings((s) => s.animationMs)
  const animationMs = useReducedMotion() ? 0 : chosenMs
  const [promo, setPromo] = useState<{ from: string; to: string; color: 'white' | 'black' } | null>(null)

  const config = (): Config => ({
    fen: props.fen,
    viewOnly: props.viewOnly ?? false,
    orientation: props.orientation,
    lastMove: props.lastMove as Key[] | undefined,
    check: props.check,
    turnColor: props.turnColor,
    coordinates,
    ranksPosition: 'left',
    animation: { enabled: animationMs > 0, duration: animationMs },
    highlight: { lastMove: true, check: true, custom: props.highlights as Map<Key, string> | undefined },
    movable: {
      free: false,
      color: props.dests ? props.turnColor : undefined,
      dests: props.dests as Map<Key, Key[]> | undefined,
      showDests: true,
    },
    premovable: { enabled: false },
    drawable: { enabled: true, autoShapes: props.shapes ?? [] },
  })

  useEffect(() => {
    if (!el.current) return
    api.current = Chessground(el.current, {
      ...config(),
      drawable: { enabled: true, brushes: { ...BRUSHES } as never, autoShapes: props.shapes ?? [] },
      movable: {
        ...config().movable,
        events: {
          after: (from, to) => {
            dirty.current = true
            const piece = api.current?.state.pieces.get(to)
            const lastRank = to[1] === '8' || to[1] === '1'
            if (piece?.role === 'pawn' && lastRank) setPromo({ from, to, color: piece.color })
            else onMove.current?.(from, to)
          },
        },
      },
    })
    last.current = null
    return () => api.current?.destroy()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coordinates])

  // The page re-renders far more often than the board changes (engine updates,
  // panel state), and each set() makes chessground redraw. Only pass a config on
  // when something in it changed, or when a drag left the board out of step with it.
  const shapesKey = JSON.stringify(props.shapes ?? [])
  const highlightsKey = props.highlights ? [...props.highlights].join(';') : ''
  useEffect(() => {
    const deps = [props.fen, props.orientation, props.lastMove?.join(), props.check, props.turnColor, props.dests, shapesKey, highlightsKey, animationMs]
    if (!dirty.current && last.current && deps.every((d, i) => Object.is(d, last.current!.deps[i]))) return
    last.current = { deps }
    dirty.current = false
    api.current?.set(config())
  })

  const choose = (p: Promotion | null) => {
    if (promo && p) onMove.current?.(promo.from, promo.to, p)
    else api.current?.set(config()) // cancelled: snap back
    setPromo(null)
  }

  return (
    <div className="board-shell select-none">
      <div ref={el} className="cg-wrap" />
      {promo && <PromotionPicker color={promo.color} file={promo.to} orientation={props.orientation} onPick={choose} />}
    </div>
  )
}

function PromotionPicker(props: {
  color: 'white' | 'black'
  file: string
  orientation: 'white' | 'black'
  onPick: (p: Promotion | null) => void
}) {
  const fileIdx = props.file.charCodeAt(0) - 97
  const col = props.orientation === 'white' ? fileIdx : 7 - fileIdx
  const top = props.color === props.orientation
  const c = props.color === 'white' ? 'w' : 'b'
  const pieceSet = useSettings((s) => s.pieceSet)
  return (
    <div className="promotion-choice" onClick={() => props.onPick(null)}>
      <div
        className="absolute flex w-[12.5%] flex-col bg-white shadow-xl dark:bg-stone-200"
        style={{ left: `${col * 12.5}%`, ...(top ? { top: 0 } : { bottom: 0, flexDirection: 'column-reverse' }) }}
      >
        {(['q', 'n', 'r', 'b'] as Promotion[]).map((p) => (
          <button
            key={p}
            className="aspect-square w-full hover:bg-accent/40"
            onClick={(e) => {
              e.stopPropagation()
              props.onPick(p)
            }}
          >
            <img src={`/pieces/${pieceSet}/${c}${p.toUpperCase()}.svg`} alt={p} className="h-full w-full" />
          </button>
        ))}
      </div>
    </div>
  )
}
