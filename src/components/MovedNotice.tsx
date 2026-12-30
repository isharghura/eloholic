import { Link } from 'react-router-dom'
import { onOldAddress } from '../lib/moved'
import { SITE } from '../lib/site'
import { sectionLink } from '../lib/section'

/** On the old address only: where the app is now and, with `saved`, how to take saved games along. */
export function MovedNotice({ saved = false }: { saved?: boolean }) {
  if (!onOldAddress()) return null
  return (
    <p className="rounded-lg border border-black/10 px-3 py-2 text-sm text-muted dark:border-white/15">
      <span className="font-medium text-stone-800 dark:text-stone-200">
        Eloholic moved to{' '}
        <a className="underline" href={SITE}>
          eloholic.com
        </a>
        .
      </span>
      {saved && (
        <>
          {' '}
          To bring your games,{' '}
          <Link className="underline" to={sectionLink('/settings', 'data')}>
            export a backup
          </Link>{' '}
          here and import it there.
        </>
      )}
    </p>
  )
}
