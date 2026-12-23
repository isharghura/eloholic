import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { buildReview, parseGame } from '../analysis/reviewGame'
import { db, saveReviews } from '../db/db'
import { gameFromPgn } from '../import/pgn'
import { loadBook } from '../openings/book'
import { decodeShare } from '../share/share'

/** Opens a shared review link (`/s#<data>`): saves the game locally, then shows its review. */
export default function Shared() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const shared = await decodeShare(hash)
      await loadBook()
      const game = gameFromPgn(shared.pgn)
      await db.games.put(game)
      if (shared.positions) {
        const parsed = parseGame(game.pgn)
        if (parsed.fens.length === shared.positions.length) {
          await saveReviews([{
            gameId: game.id,
            engine: 'shared',
            depth: shared.depth ?? 0,
            createdAt: Date.now(),
            positions: shared.positions,
            ...buildReview(parsed, shared.positions),
          }])
        }
      }
      if (cancelled) return
      const q = new URLSearchParams()
      if (shared.ply) q.set('ply', String(shared.ply))
      if (shared.orientation === 'black') q.set('o', 'b')
      const qs = q.toString()
      navigate(`/review/${encodeURIComponent(game.id)}${qs ? `?${qs}` : ''}`, { replace: true })
    })().catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [hash, navigate])

  return (
    <div className="mx-auto max-w-md p-10 text-center">
      {error ? (
        <div className="space-y-3">
          <div className="text-[var(--ink-blunder)]">{error}</div>
          <Link className="text-accent underline" to="/">
            Go to Eloholic
          </Link>
        </div>
      ) : (
        <div className="text-muted">Opening shared game…</div>
      )}
    </div>
  )
}
