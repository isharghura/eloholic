/** The last page outside a review: where the review's back button goes on phones. */
let lastPage = '/'

/** Pages that lead straight into a review, or are a step within one (a bot game from its position), are not where back should go. */
const PASS_THROUGH = /^\/((review|analysis|open|s)([/?]|$)|play\?)/

export function notePage(path: string) {
  if (!PASS_THROUGH.test(path)) lastPage = path
}

export function backTo() {
  return lastPage
}
