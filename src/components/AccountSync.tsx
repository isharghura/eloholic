import { useLiveQuery } from 'dexie-react-hooks'
import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../db/db'
import { useImport, type SyncResult } from '../import/importStore'
import { ownerKey } from '../import/owner'
import { accountKey, otherPlatform, siteName, useSettings, type Account } from '../settings'
import { formatTime, timeAgo } from '../lib/format'
import { useIsSaved } from '../import/useIsSaved'

const site = (a: Account) => siteName(a.platform)


/** Re-render every minute so "5 min ago" stays true. */
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

function resultText(r: SyncResult): string {
  const games = r.newGames === 0 ? 'No new games' : `${r.newGames} new ${r.newGames === 1 ? 'game' : 'games'}`
  const failed = r.failed.length ? `. Couldn't reach ${r.failed.map((a) => a.username).join(', ')}` : ''
  return `${games}${failed}.`
}

/** "Refreshing 2 of 3: magnus (lichess), 40 games checked" while a refresh (or the first import) runs. */
function Progress() {
  const imp = useImport()
  const saved = useIsSaved()
  if (!imp.running || !saved(imp.running)) return null
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted">
      <span className="min-w-0 truncate">
        {imp.running.first ? 'Importing' : 'Refreshing'} {imp.queue && imp.queue.total > 1 && `${imp.queue.index + 1} of ${imp.queue.total}: `}
        {imp.running.username} ({site(imp.running)}){imp.progress && `, ${imp.progress.games} games${imp.running.first ? '' : ' checked'}`}
      </span>
      <button type="button" className="shrink-0 underline" onClick={imp.cancel}>
        Cancel
      </button>
    </div>
  )
}

function Outcome({ link = true }: { link?: boolean }) {
  const imp = useImport()
  const saved = useIsSaved()
  if (imp.running || imp.queue) return null
  const error = imp.error && saved(imp.errorFor) ? imp.error : null
  if (!imp.lastSync && !error) return null
  return (
    <div className="space-y-1 text-sm">
      {imp.lastSync && (
        <div>
          {resultText(imp.lastSync)}{' '}
          {link && imp.lastSync.newGames > 0 && (
            <Link to="/games" className="text-accent underline">
              See them
            </Link>
          )}
        </div>
      )}
      {error && <div className="text-[var(--ink-blunder)]">{error}</div>}
    </div>
  )
}

/**
 * Says so when chess.com is slow to list a game you've finished, so a refresh that finds nothing doesn't look broken.
 * Either we know of a game that isn't listed yet, or chess.com had nothing newly built to give and one may be missing:
 * that much is only worth saying to someone who has just pressed Refresh, and so expects a game.
 */
function BehindNote() {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  const now = useNow()
  const rows = useLiveQuery(() => db.sync.bulkGet(accounts.map((a) => ownerKey(a.platform, a.username))), [accounts])
  if (!rows || imp.running || imp.queue) return null
  const behind = rows.some((r) => r?.behind)
  const retryAt = Math.min(...rows.map((r) => r?.late?.retryAt ?? Infinity))
  const again = retryAt > now && retryAt !== Infinity ? ` Checking again at ${formatTime(retryAt)}.` : ''
  const asked = !!imp.lastSync && !imp.lastSync.auto
  if (!behind && !(again && asked)) return null
  return (
    <div className="text-sm text-muted">
      {behind ? `chess.com hasn't listed your latest game yet.${again || ' That can take a while.'}` : `If you've just finished a game, chess.com may not show it yet.${again}`}
    </div>
  )
}

/** One quiet line for Home: when your games last synced, a Refresh link, and progress while it runs. */
export function SyncLine() {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  const saved = useIsSaved()
  const busy = !!imp.running || !!imp.queue
  const now = useNow()
  // The oldest sync across your accounts: "synced 5 min ago" should hold for all of them.
  const oldest = useLiveQuery(async () => {
    const rows = await db.sync.bulkGet(accounts.map((a) => ownerKey(a.platform, a.username)))
    return rows.some((r) => !r) ? null : Math.min(...rows.map((r) => r!.lastSync))
  }, [accounts])

  if (accounts.length === 0) return null
  const error = !busy && imp.error && saved(imp.errorFor) ? imp.error : null
  const fresh = !busy && imp.lastSync && imp.lastSync.newGames > 0 ? imp.lastSync.newGames : 0

  return (
    <div className="space-y-1 text-sm text-muted">
      {busy && imp.running && saved(imp.running) ? (
        <Progress />
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5">
          <span>
            {oldest ? `Synced ${timeAgo(oldest, now)}` : 'Not synced yet'}
            {fresh > 0 && `, ${fresh} new ${fresh === 1 ? 'game' : 'games'}`}
          </span>
          <button type="button" className="underline hover:text-stone-900 dark:hover:text-stone-100" disabled={busy} onClick={() => imp.syncAll()}>
            Refresh
          </button>
        </div>
      )}
      {error && <div className="text-[var(--ink-blunder)]">{error}</div>}
      <BehindNote />
    </div>
  )
}

/** One button for the Games page header: refreshes every account. */
export function RefreshAllButton() {
  const accounts = useSettings((s) => s.accounts)
  const imp = useImport()
  if (accounts.length === 0) return null
  const busy = !!imp.running || !!imp.queue
  return (
    <button className="btn-ghost px-4 py-2" disabled={busy} onClick={() => imp.syncAll()}>
      {busy ? 'Refreshing…' : accounts.length > 1 ? 'Refresh all accounts' : 'Refresh games'}
    </button>
  )
}

/** Progress and result lines for pages that only show the button. */
export function SyncStatus() {
  return (
    <>
      <Progress />
      <Outcome link={false} />
      <BehindNote />
    </>
  )
}

/**
 * Your accounts as chips, then "+ Add account". Tapping a chip shows only that account's games; tapping it again shows all.
 * One line that scrolls sideways on phones, so the games below start high on the screen.
 */
export function AccountChips({
  adding,
  onAdd,
  filter,
  onFilter,
}: {
  adding: boolean
  onAdd: () => void
  /** The account whose games are shown, or null for all of them. */
  filter: Account | null
  onFilter: (a: Account | null) => void
}) {
  const accounts = useSettings((s) => s.accounts)
  const on = (a: Account) => !!filter && accountKey(filter) === accountKey(a)
  return (
    <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
      {accounts.map((a) => (
        <button
          type="button"
          key={accountKey(a)}
          aria-pressed={on(a)}
          title={on(a) ? 'Show all your games' : `Show only ${a.username}'s games`}
          onClick={() => onFilter(on(a) ? null : a)}
          className={`chip shrink-0 whitespace-nowrap font-normal transition-colors ${
            on(a)
              ? 'bg-accent text-accent-ink'
              : 'bg-black/5 text-muted hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10'
          }`}
        >
          <span className={`font-medium ${on(a) ? '' : 'text-stone-800 dark:text-stone-200'}`}>{a.username}</span> ({site(a)})
          {on(a) && <X size={11} strokeWidth={2.5} className="ml-1 inline -translate-y-px" aria-hidden />}
        </button>
      ))}
      <button
        type="button"
        aria-expanded={adding}
        aria-label="Add account"
        onClick={onAdd}
        className={`chip inline-flex shrink-0 items-center gap-1 whitespace-nowrap ring-1 ring-inset transition-colors ${
          adding
            ? 'bg-accent text-accent-ink ring-transparent'
            : 'text-stone-600 ring-black/15 hover:bg-black/5 dark:text-stone-300 dark:ring-white/15 dark:hover:bg-white/5'
        }`}
      >
        <Plus size={12} strokeWidth={2.5} aria-hidden />
        Add<span className="hidden sm:inline"> account</span>
      </button>
    </div>
  )
}

const NUDGE_KEY = 'other-site-nudge-dismissed'

/** "Got a lichess account too?" while all your accounts are on one site, until you add one there or dismiss it. */
export function OtherSiteNudge({ onAdd }: { onAdd: (p: Account['platform']) => void }) {
  const accounts = useSettings((s) => s.accounts)
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(NUDGE_KEY) === '1')
  const other = otherPlatform(accounts)
  if (!other || dismissed) return null
  const dismiss = () => {
    localStorage.setItem(NUDGE_KEY, '1')
    setDismissed(true)
  }
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <span>
        Got a {siteName(other)} account too?{' '}
        <button type="button" className="text-accent underline" onClick={() => onAdd(other)}>
          Add it
        </button>
      </span>
      <button type="button" className="rounded p-0.5 hover:bg-black/5 dark:hover:bg-white/5" aria-label="Dismiss" onClick={dismiss}>
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
