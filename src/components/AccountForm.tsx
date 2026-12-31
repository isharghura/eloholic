import { useEffect, useRef, useState } from 'react'
import { useImport } from '../import/importStore'
import { useIsSaved } from '../import/useIsSaved'
import { scrollBehavior } from '../lib/motion'
import { siteName, type Account } from '../settings'

const PLATFORM_KEY = 'home-platform'

/**
 * Site toggle, username and Import. With `autoFocus` it scrolls itself into view and focuses the username,
 * so opening it from a link never leaves it off-screen.
 */
export function AccountForm({
  initialPlatform,
  autoFocus = false,
  onDone,
  onCancel,
}: {
  initialPlatform?: Account['platform'] | null
  autoFocus?: boolean
  /** Called once the account is saved, with the number of new games it brought. */
  onDone?: (account: Account, newGames: number) => void
  onCancel?: () => void
}) {
  const imp = useImport()
  const saved = useIsSaved()
  const [platform, setPlatformState] = useState<Account['platform']>(
    () => initialPlatform ?? (localStorage.getItem(PLATFORM_KEY) === 'lichess' ? 'lichess' : 'chesscom'),
  )
  const setPlatform = (p: Account['platform']) => {
    setPlatformState(p)
    localStorage.setItem(PLATFORM_KEY, p)
  }
  const [username, setUsername] = useState('')
  const importing = !!imp.running && (!!imp.running.first || !saved(imp.running))
  const formRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!autoFocus) return
    formRef.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
    inputRef.current?.focus({ preventScroll: true })
  }, [autoFocus])

  const doImport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return
    // Stay here: once the account is saved, Home shows its newest games.
    const account = { platform, username: username.trim() }
    const n = await imp.start(account)
    if (n !== null) {
      setUsername('')
      onDone?.(account, n)
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={doImport}
      onKeyDown={(e) => e.key === 'Escape' && onCancel?.()}
      className="card scroll-mt-20 scroll-mb-[calc(4.5rem+env(safe-area-inset-bottom))] md:scroll-mb-4 space-y-4 p-5"
    >
      <div className="flex gap-2">
        {(['chesscom', 'lichess'] as const).map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => {
              setPlatform(p)
              inputRef.current?.focus()
            }}
            aria-pressed={platform === p}
            className={`btn flex-1 py-2 ${platform === p ? 'bg-accent text-accent-ink' : 'bg-black/5 dark:bg-white/5'}`}
          >
            {siteName(p)}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          className="input min-w-0 flex-1 text-base"
          placeholder={`Your ${siteName(platform)} username`}
          aria-label={`${siteName(platform)} username`}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="btn-primary py-2.5 px-6 text-base sm:py-1.5" disabled={!!imp.running || !!imp.queue || !username.trim()}>
          {importing ? 'Importing…' : 'Import games'}
        </button>
        {onCancel && !importing && (
          <button type="button" className="btn-ghost py-2.5 sm:py-1.5" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {importing && imp.progress && (
        <div className="flex items-center justify-between text-sm text-muted">
          <span>
            {imp.progress.phase}, {imp.progress.games} games
          </span>
          <button type="button" className="underline" onClick={imp.cancel}>
            Cancel import
          </button>
        </div>
      )}
      {imp.error && !saved(imp.errorFor) && <div className="text-sm text-[var(--ink-blunder)]">{imp.error}</div>}
    </form>
  )
}
