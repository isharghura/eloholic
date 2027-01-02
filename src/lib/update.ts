/**
 * An open tab keeps running the version of the site it was opened with. This notices when there's
 * a newer one, so the tab can switch to it the next time it changes page (see Pages in App.tsx).
 */

const MINUTE = 60_000
/** The version this tab last reloaded for. */
const UPDATED_TO = 'updated-to'

/** When this tab last asked; it starts out with the newest version. */
let lookedAt = Date.now()
let found: { version: string; readyAt: number } | null = null
let reloading: Promise<void> | null = null

/** A version goes by the name of its main script, which changes with anything in the app's code. */
const versionIn = (html: string) => html.match(/<script type="module"[^>]* src="(\/assets\/[^"]+)"/)?.[1]
const runningVersion = () => document.querySelector('script[type=module][src]')?.getAttribute('src')

/** Ask the site whether it has a new version: at most once a minute, and not again once it does. */
export async function lookForUpdate() {
  const now = Date.now()
  const since = now - lookedAt
  if (found || since < MINUTE) return
  lookedAt = now
  const version = await fetch('/', { cache: 'no-store' }).then(async (r) => (r.ok ? versionIn(await r.text()) : undefined)).catch(() => undefined)
  if (!version || version === runningVersion() || version === updatedTo()) return
  // For up to a minute after an update, the site can still mix files of both versions. After a
  // long time away, the update is hardly ever that fresh.
  found = { version, readyAt: since > 10 * MINUTE ? now : now + MINUTE }
}

/**
 * Reload into the new version, if there is one and `now` is a good time. Call it once the address
 * is the next page's. While the promise it returns is pending, the reload is on its way. It does
 * end, so a reload that was stopped doesn't leave the tab stuck.
 */
export function moveToUpdate(now: boolean): Promise<void> | null {
  if (reloading) return reloading
  if (!now || !found || Date.now() < found.readyAt || !navigator.onLine) return null
  try {
    // Once per version: on a slow connection the reload can open the saved copy of the old one.
    sessionStorage.setItem(UPDATED_TO, found.version)
  } catch {
    return null
  }
  location.reload()
  return (reloading = new Promise((done) => setTimeout(done, 10_000)))
}

function updatedTo(): string | null {
  try {
    return sessionStorage.getItem(UPDATED_TO)
  } catch {
    return null
  }
}
