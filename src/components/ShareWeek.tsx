import { useEffect, useRef, useState } from 'react'
import type { WeekReport } from '../stats/weekly'
import { canvasToPng, drawWeekCard } from '../share/weekCard'
import { useSettings } from '../settings'
import { track } from '../lib/analytics'

type Method = 'share' | 'copy' | 'download'

/** "Share" on Your week: draws the week as an image, then share, copy or download it. */
export function ShareWeekButton({ r }: { r: WeekReport }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn-ghost !px-2.5 !py-1" onClick={() => setOpen(true)}>
        Share
      </button>
      {open && <ShareWeekDialog r={r} onClose={() => setOpen(false)} />}
    </>
  )
}

function ShareWeekDialog({ r, onClose }: { r: WeekReport; onClose: () => void }) {
  const boardTheme = useSettings((s) => s.boardTheme)
  const pieceSet = useSettings((s) => s.pieceSet)
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let url: string | null = null
    let live = true
    drawWeekCard(r, { boardTheme, pieceSet })
      .then(canvasToPng)
      .then((blob) => {
        if (!live) return
        url = URL.createObjectURL(blob)
        setPng({ blob, url })
      })
      .catch((e) => live && setError((e as Error).message || 'Could not draw the card'))
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
    // Drawn once per opening; the week can't change while the dialog is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const file = png && new File([png.blob], `eloholic-week-${new Date(r.start).toISOString().slice(0, 10)}.png`, { type: 'image/png' })
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write

  const act = async (method: Method) => {
    if (!png || !file) return
    setDone(null)
    try {
      if (method === 'share') {
        await navigator.share({ files: [file], text: 'My week in chess · reviewed free at https://eloholic.pages.dev' })
      } else if (method === 'copy') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.blob })])
        setDone('Copied. Paste it into a post or a chat.')
      } else {
        const a = document.createElement('a')
        a.href = png.url
        a.download = file.name
        a.click()
        setDone('Saved to your downloads.')
      }
      track('week_card_shared', { method })
    } catch (e) {
      // Closing the share sheet isn't an error.
      if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'That didn’t work')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share your week"
        className="card flex max-h-full w-full max-w-md flex-col gap-4 overflow-auto p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Share your week</h2>
          <button ref={closeRef} className="btn-ghost !px-2.5 !py-1" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="aspect-[4/5] w-full overflow-hidden rounded-lg bg-[#1b1916]">
          {png ? (
            <img src={png.url} alt="Your week as an image: games, accuracy, rating and your move of the week" className="h-full w-full" />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-stone-400">{error ?? 'Drawing your week…'}</div>
          )}
        </div>
        <p className="text-xs text-muted">No usernames on it, yours or your opponents’.</p>
        <div className="flex flex-wrap gap-2">
          {canShare && (
            <button className="btn-primary" disabled={!png} onClick={() => act('share')}>
              Share…
            </button>
          )}
          {canCopy && (
            <button className={canShare ? 'btn-ghost' : 'btn-primary'} disabled={!png} onClick={() => act('copy')}>
              Copy image
            </button>
          )}
          <button className={canShare || canCopy ? 'btn-ghost' : 'btn-primary'} disabled={!png} onClick={() => act('download')}>
            Download
          </button>
        </div>
        {done && <div className="text-sm text-muted">{done}</div>}
        {png && error && <div className="text-sm text-[var(--ink-blunder)]">{error}</div>}
      </div>
    </div>
  )
}
