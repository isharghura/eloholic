import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../db/db'
import { gameFromPgn } from '../import/pgn'
import { track } from '../lib/analytics'
import { scrollBehavior } from '../lib/motion'
import { loadBook } from '../openings/book'

/** Paste a game's PGN to review it. */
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
      await loadBook()
      const g = gameFromPgn(pgn)
      await db.games.put(g)
      track('pgn_pasted')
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
        aria-label="PGN"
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
