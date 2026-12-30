import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { savePastedGame } from '../import/pasted'
import { readGameUrl } from '../import/openLink'
import { openGame } from '../import/openGame'
import { track } from '../lib/analytics'
import { scrollBehavior } from '../lib/motion'
import { useSettings } from '../settings'

/** Paste a game's PGN or game link to review it. */
export function PgnForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const navigate = useNavigate()
  const boxRef = useRef<HTMLTextAreaElement>(null)
  // Opened from a link: bring it on screen, not below the fold.
  useEffect(() => {
    if (!autoFocus) return
    boxRef.current?.closest('.card')?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
    boxRef.current?.focus({ preventScroll: true })
  }, [autoFocus])
  const [pgn, setPgn] = useState('')
  const [pgnError, setPgnError] = useState<string | null>(null)

  const doPgn = async () => {
    setPgnError(null)
    try {
      const { accounts, lichessToken } = useSettings.getState()
      const link = readGameUrl(pgn)
      let g
      if (link) {
        const opened = await openGame(link.site, link.id, { accounts, lichessToken: lichessToken || undefined })
        g = opened.game
        track('game_opened_from_site', { site: link.site, from: opened.from, yours: !!g.userColor })
      } else {
        g = await savePastedGame(pgn, accounts)
        track('pgn_pasted')
      }
      navigate(`/review/${encodeURIComponent(g.id)}`)
    } catch (e) {
      setPgnError((e as Error).message || 'Could not read that PGN')
    }
  }

  return (
    <div className="card scroll-mt-20 scroll-mb-4 space-y-3 p-4 sm:p-5">
      <textarea
        ref={boxRef}
        className="input h-28 w-full font-mono text-xs"
        placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 ...'}
        value={pgn}
        onChange={(e) => setPgn(e.target.value)}
        aria-label="PGN or game link"
      />
      <div className="flex items-center justify-between">
        <span className="text-sm text-[var(--ink-blunder)]">{pgnError}</span>
        <button className="btn-primary" disabled={!pgn.trim()} onClick={doPgn}>
          Review this game
        </button>
      </div>
    </div>
  )
}
