import { Check, ClipboardCopy, Download, Link2, MessageSquareText } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AnalysisRecord, GameRecord } from '../db/db'
import { track } from '../lib/analytics'
import { encodeShare, shareUrl } from '../share/share'
import { MENU_SHEET, MoreMenu, type MenuItem } from './MoreMenu'

type Kind = 'link' | 'pgn' | 'ai'
const COPIED: Record<Kind, string> = { link: 'Link copied', pgn: 'PGN copied', ai: 'Copied, paste it in your chat' }
const BY_HAND: Record<Kind, string> = { link: 'Copy this link', pgn: 'Copy this PGN', ai: 'Copy this into your AI chat' }
const TEST_ID: Record<Kind, string> = { link: 'share-url', pgn: 'share-pgn', ai: 'ai-prompt' }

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
  /** The game and its review as text for an AI chat. */
  aiPrompt: () => string
}) {
  const [copied, setCopied] = useState<Kind | null>(null)
  const [manual, setManual] = useState<{ kind: Kind; text: string } | null>(null)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  const pgn = props.game.pgn.trim() + '\n'
  const copy = async (kind: Kind, text: string) => {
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
  const copyForAi = () => {
    track('ai_prompt_copied', { reviewed: !!props.analysis })
    return copy('ai', props.aiPrompt())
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
    { label: 'Copy for an AI chat', icon: MessageSquareText, onClick: copyForAi },
  ]
  return (
    <MoreMenu
      groups={[props.items, share]}
      onOpen={() => setManual(null)}
      onDismiss={() => setManual(null)}
      status={
        copied && (
          <>
            <Check className="h-4 w-4" aria-hidden />
            <span className="whitespace-nowrap">{COPIED[copied]}</span>
          </>
        )
      }
    >
      {manual && (
        <div className={`${MENU_SHEET} w-[min(20rem,calc(100vw-1.5rem))] space-y-2 p-3 text-sm`}>
          <div className="flex items-center justify-between">
            <span className="font-semibold">{BY_HAND[manual.kind]}</span>
            <button className="text-muted" onClick={() => setManual(null)} aria-label="Close">
              ✕
            </button>
          </div>
          <textarea
            className={`input w-full resize-none font-mono text-xs ${manual.kind === 'link' ? 'h-20' : 'h-40'}`}
            readOnly
            value={manual.text}
            data-testid={TEST_ID[manual.kind]}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </MoreMenu>
  )
}
