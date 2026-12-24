/** Set while a reload hasn't been followed by a page that loaded. */
const RELOADED = 'reloaded-for-page'

/**
 * Load a page's code. Every update of the site removes the files of the version before it, so
 * a tab from before an update can't open a page it hasn't fetched yet. Reload it then: the
 * address is already the new page's, and the reload brings the new version. Only once, as a
 * second failure in a row has another cause.
 */
export async function loadPage<T>(load: () => Promise<T>): Promise<T> {
  let page: T
  try {
    page = await load()
  } catch (e) {
    if (!navigator.onLine || !markReload()) throw e
    location.reload()
    // Keep waiting: the reload is on its way.
    return new Promise(() => {})
  }
  clearReload()
  return page
}

/** Returns false when this tab has just been reloaded, or can't remember that it was. */
function markReload(): boolean {
  try {
    if (sessionStorage.getItem(RELOADED)) return false
    sessionStorage.setItem(RELOADED, '1')
    return true
  } catch {
    return false
  }
}

function clearReload() {
  try {
    sessionStorage.removeItem(RELOADED)
  } catch {
    // Storage is blocked, so there was no mark.
  }
}
