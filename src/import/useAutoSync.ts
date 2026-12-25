import { useEffect } from 'react'
import { db } from '../db/db'
import { track } from '../lib/analytics'
import { useSettings } from '../settings'
import { useImport } from './importStore'
import { ownerKey } from './owner'

/** Refresh on visit (and on coming back to the tab) once a sync is this old. */
const AUTO_SYNC_AFTER = 2 * 60_000
let lastAutoSync = 0

/**
 * Pull in new games without a button press: when the page opens, or the tab comes back
 * into view (you went off to play a few) or online, and any account hasn't synced for a couple of minutes.
 */
export function useAutoSync() {
  const accounts = useSettings((s) => s.accounts)
  useEffect(() => {
    if (accounts.length === 0) return
    let cancelled = false
    const check = async () => {
      if (!navigator.onLine || Date.now() - lastAutoSync < AUTO_SYNC_AFTER) return
      const rows = await db.sync.bulkGet(accounts.map((a) => ownerKey(a.platform, a.username)))
      const stale = rows.some((r) => !r || Date.now() - r.lastSync > AUTO_SYNC_AFTER)
      const imp = useImport.getState()
      if (cancelled || !stale || imp.running || imp.queue || Date.now() - lastAutoSync < AUTO_SYNC_AFTER) return
      lastAutoSync = Date.now()
      track('home_sync_auto', { accounts: accounts.length })
      imp.syncAll()
    }
    check()
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', check)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', check)
    }
  }, [accounts])
}
