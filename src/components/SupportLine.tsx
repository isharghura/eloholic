import { track } from '../lib/analytics'

/** Where to give money towards the site's costs. No account needed there, unlike GitHub Sponsors. */
const SUPPORT_URL = 'https://ko-fi.com/isharghura'

/** One quiet line asking for help with the domain. */
export function SupportLine({ from, className = '' }: { from: 'home' | 'settings'; className?: string }) {
  return (
    <p className={`text-sm text-muted ${className}`}>
      Eloholic is free and has no ads.{' '}
      <a className="underline" href={SUPPORT_URL} target="_blank" rel="noreferrer" onClick={() => track('support_link_opened', { from })}>
        Help pay for the domain
      </a>
      .
    </p>
  )
}
