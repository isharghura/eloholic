/** Kept for the tab, as it reloads when the site has a new version. */
const LAST_PAGE = 'last-page'

/** The last page outside a review: where the review's back button goes on phones. */
let lastPage = '/'
try {
  lastPage = sessionStorage.getItem(LAST_PAGE) ?? '/'
} catch {
  // Storage is blocked: Home it is.
}

/** Pages that lead straight into a review, or are a step within one (a bot game from its position), are not where back should go. */
const PASS_THROUGH = /^\/((review|analysis|open|s)([/?]|$)|play\?)/

export function notePage(path: string) {
  if (PASS_THROUGH.test(path)) return
  lastPage = path
  try {
    sessionStorage.setItem(LAST_PAGE, path)
  } catch {
    // Then it's only known until the tab reloads.
  }
}

export function backTo() {
  return lastPage
}
