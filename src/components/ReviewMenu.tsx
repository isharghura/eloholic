import { Check, ClipboardCopy, Download, Ellipsis, Link2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AnalysisRecord, GameRecord } from '../db/db'
import { track } from '../lib/analytics'
import { encodeShare, shareUrl } from '../share/share'

export interface MenuItem {
  label: string
  icon: LucideIcon
  onClick: () => void
  /** Only below desktop, where there are no tabs for it. */
  phoneOnly?: boolean
}

/** A file name for the game's PGN, like "dawgledore-vs-Yaroslav-20-2026-12-21.pgn". */
function pgnFileName(game: Pick<GameRecord, 'white' | 'black' | 'date'>): string {
  const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'player'
  const day = new Date(game.date)
  const date = Number.isNaN(day.getTime())
    ? ''
    : `-${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  return `${safe(game.white.name)}-vs-${safe(game.black.name)}${date}.pgn`
}

/**
 * The review's ⋯ menu: the less used actions, then sharing. A link carries the game and its
 * evals itself. If the browser blocks the clipboard, the text is shown to copy by hand.
 */
export function ReviewMenu(props: {
  items: MenuItem[]
  game: GameRecord
  analysis: AnalysisRecord | null
  ply: number
  orientation: 'white' | 'black'
}) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'link' | 'pgn' | null>(null)
  const [manual, setManual] = useState<{ kind: 'link' | 'pgn'; text: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])
  useEffect(() => {
    if (!open && !manual) return
    const dismiss = () => {
      setOpen(false)
      setManual(null)
    }
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) dismiss()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss()
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, manual])

  const pgn = props.game.pgn.trim() + '\n'
  const copy = async (kind: 'link' | 'pgn', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
    } catch {
      // Clipboard blocked (permissions, insecure context): show the text to copy by hand.
      setManual({ kind, text })
    }
  }
  const copyLink = async () => {
    const { game, analysis } = props
    const fragment = await encodeShare({
      pgn: game.pgn,
      positions: analysis?.positions,
      depth: analysis?.depth,
      ply: props.ply,
      orientation: props.orientation,
    })
    track('share_link_copied', { reviewed: !!analysis })
    await copy('link', shareUrl(window.location.origin, fragment))
  }
  const copyPgn = () => {
    track('pgn_copied')
    return copy('pgn', pgn)
  }
  const downloadPgn = () => {
    track('pgn_downloaded')
    const url = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }))
    const a = document.createElement('a')
    a.href = url
    a.download = pgnFileName(props.game)
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const share: MenuItem[] = [
    { label: 'Copy link to this review', icon: Link2, onClick: copyLink },
    { label: 'Copy PGN', icon: ClipboardCopy, onClick: copyPgn },
    { label: 'Download PGN', icon: Download, onClick: downloadPgn },
  ]
  const row = (item: MenuItem) => (
    <button
      key={item.label}
      role="menuitem"
      className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5 ${item.phoneOnly ? 'lg:hidden' : ''}`}
      onClick={() => {
        setOpen(false)
        item.onClick()
      }}
    >
      <item.icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      <span className="truncate">{item.label}</span>
    </button>
  )
  const sheet = 'absolute right-0 top-full z-50 mt-1 rounded-lg bg-white shadow-lg ring-1 ring-black/10 dark:bg-[#2a2c30] dark:ring-white/10'

  return (
    <div ref={box} className="relative">
      <button
        className="flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted hover:text-stone-900 dark:hover:text-stone-100"
        aria-label={copied ? undefined : 'More'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-live="polite"
        onClick={() => {
          setManual(null)
          setOpen((o) => !o)
        }}
      >
        {copied ? (
          <>
            <Check className="h-4 w-4" aria-hidden />
            <span className="whitespace-nowrap">{copied === 'link' ? 'Link copied' : 'PGN copied'}</span>
          </>
        ) : (
          <Ellipsis className="h-5 w-5" aria-hidden />
        )}
      </button>
      {open && (
        <div role="menu" className={`${sheet} w-64 overflow-hidden py-1`}>
          {props.items.map(row)}
          <div className="my-1 border-t border-black/10 dark:border-white/10" />
          {share.map(row)}
        </div>
      )}
      {manual && (
        <div className={`${sheet} w-[min(20rem,calc(100vw-1.5rem))] space-y-2 p-3 text-sm`}>
          <div className="flex items-center justify-between">
            <span className="font-semibold">{manual.kind === 'link' ? 'Copy this link' : 'Copy this PGN'}</span>
            <button className="text-muted" onClick={() => setManual(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <textarea
            className={`input w-full resize-none font-mono text-xs ${manual.kind === 'link' ? 'h-20' : 'h-40'}`}
            readOnly
            value={manual.text}
            data-testid={manual.kind === 'link' ? 'share-url' : 'share-pgn'}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </div>
  )
}
