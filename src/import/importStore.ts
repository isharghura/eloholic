import { create } from 'zustand'
import { useSettings, type Account } from '../settings'
import { db } from '../db/db'
import { importChesscom } from './chesscom'
import { importLichess } from './lichess'
import { ownerKey } from './owner'
import { isSaved } from './useIsSaved'
import type { ImportProgress } from './types'
import { track } from '../lib/analytics'

/** What the last refresh (one account, or all of them) brought in. */
export interface SyncResult {
  accounts: Account[]
  /** Games that weren't in this browser before; re-fetched ones don't count. */
  newGames: number
  /** Accounts that couldn't be reached. */
  failed: Account[]
  /** The app's own doing, not a press of Refresh. */
  auto?: boolean
}

interface ImportState {
  /** `first` when it's the first import of an account of yours. */
  running: (Account & { friend?: boolean; first?: boolean }) | null
  progress: ImportProgress | null
  /** Set while "Refresh all" works through your accounts. */
  queue: { index: number; total: number } | null
  error: string | null
  /** The account the error is about. */
  errorFor: Account | null
  lastSync: SyncResult | null
  controller: AbortController | null
  /** Import or sync an account. `friend` keeps the games apart from yours, for Compare. Returns the number of new games. */
  start: (a: Account, opts?: { friend?: boolean }) => Promise<number | null>
  /** Sync each of your accounts in turn. `auto` when nobody asked for it. */
  syncAll: (opts?: { auto?: boolean }) => Promise<void>
  cancel: () => void
}

const countGames = (a: Account, friend: boolean) =>
  db.games.where('owner').equals(ownerKey(a.platform, a.username, friend)).count()

export const useImport = create<ImportState>((set, get) => {
  let cancelled = false

  /** Import one account; the number of new games, or null if it failed or was cancelled. */
  async function run(account: Account, friend: boolean): Promise<number | null> {
    get().controller?.abort()
    const controller = new AbortController()
    const first = !friend && !isSaved(useSettings.getState().accounts, account)
    set({ running: { ...account, friend, first }, progress: { phase: 'Starting…', games: 0 }, error: null, errorFor: null, controller })
    const opts = {
      maxGames: useSettings.getState().importLimit || undefined,
      token: useSettings.getState().lichessToken || undefined,
      friend,
      signal: controller.signal,
      onProgress: (p: ImportProgress) => {
        // A big first import takes minutes. Save the account with its first games, so puzzles and openings
        // work meanwhile, and closing the tab part-way doesn't lose it: the next visit fetches the rest.
        if (first && p.games > 0 && !controller.signal.aborted) useSettings.getState().addAccount(account)
        set({ progress: p })
      },
    }
    try {
      const before = await countGames(account, friend)
      const count =
        account.platform === 'chesscom' ? await importChesscom(account.username, opts) : await importLichess(account.username, opts)
      const newGames = (await countGames(account, friend)) - before
      if (friend) useSettings.getState().addFriend(account)
      else useSettings.getState().addAccount(account)
      track('games_imported', { platform: account.platform, games: count, friend })
      return newGames
    } catch (e) {
      const err = e as Error
      if (err.name !== 'AbortError') {
        const msg =
          err.message === 'Failed to fetch' || err.name === 'TypeError'
            ? `Couldn't reach ${account.platform === 'chesscom' ? 'chess.com' : 'lichess'}. Check your connection and try again.`
            : err.message
        set({ error: msg, errorFor: account })
      } else if (first && cancelled) {
        // Perhaps the wrong username: don't keep an account they called off.
        useSettings.getState().removeAccount(account)
      }
      return null
    } finally {
      if (get().controller === controller) set({ running: null, progress: null, controller: null })
    }
  }

  return {
    running: null,
    progress: null,
    queue: null,
    error: null,
    errorFor: null,
    lastSync: null,
    controller: null,
    async start(account, { friend = false } = {}) {
      cancelled = false
      const n = await run(account, friend)
      if (!friend && !cancelled) set({ lastSync: { accounts: [account], newGames: n ?? 0, failed: n === null ? [account] : [] } })
      return n
    },
    async syncAll({ auto = false } = {}) {
      const accounts = useSettings.getState().accounts
      if (!accounts.length || get().queue || get().running) return
      cancelled = false
      let newGames = 0
      let lastError: Pick<ImportState, 'error' | 'errorFor'> = { error: null, errorFor: null }
      const failed: Account[] = []
      try {
        for (const [index, a] of accounts.entries()) {
          set({ queue: { index, total: accounts.length } })
          const n = await run(a, false)
          if (cancelled) break
          if (n === null) {
            failed.push(a)
            lastError = { error: get().error, errorFor: get().errorFor }
          } else newGames += n
        }
      } finally {
        // Keep the last failure on show, even if a later account went through.
        set({ queue: null, ...lastError, lastSync: cancelled ? get().lastSync : { accounts, newGames, failed, auto } })
      }
    },
    cancel() {
      cancelled = true
      get().controller?.abort()
    },
  }
})
