/**
 * Anonymous usage counts (PostHog), so we can tell how many people use the
 * app and which features they use.
 *
 * Only in production builds that have VITE_POSTHOG_PROJECT_TOKEN set.
 * Privacy: no cookies (a random ID in localStorage, so returning visitors
 * count once), no autocapture of clicks or text, no session recording,
 * surveys or heatmaps, and no scripts loaded from PostHog besides the SDK.
 * Browsers set to Do Not Track send nothing. Nobody is identified, and
 * URLs are scrubbed before sending: game ids (which can hold a friend's
 * username) and shared-game links never leave the browser. Events carry counts and settings, never usernames or moves.
 */
import type { CaptureResult, PostHog } from 'posthog-js'

const TOKEN = import.meta.env.VITE_POSTHOG_PROJECT_TOKEN as string | undefined
const HOST = import.meta.env.VITE_POSTHOG_HOST as string | undefined

let client: PostHog | null = null
let queue: [string, Record<string, unknown>?][] | null = []

/** Path without game ids, query or hash: `/review/chesscom:123?ply=4` → `/review/:id`. */
export function scrubPath(path: string): string {
  return path
    .split(/[?#]/)[0]
    .replace(/^\/review\/.+/, '/review/:id')
    .replace(/^\/open\/([^/]+)\/.+/, '/open/$1/:id')
}

/** Same-origin URLs lose their query, hash and game ids; other URLs keep only their origin. */
export function scrubUrl(value: string, origin: string): string {
  if (value.startsWith('/')) return scrubPath(value)
  try {
    const u = new URL(value)
    return u.origin === origin ? origin + scrubPath(u.pathname) : u.origin
  } catch {
    return value
  }
}

function scrub(props: Record<string, unknown> | undefined, origin: string) {
  if (!props) return
  for (const [k, v] of Object.entries(props)) {
    if (typeof v !== 'string') continue
    if (/(url|pathname|referrer)$/i.test(k)) props[k] = scrubUrl(v, origin)
  }
}

export function beforeSend(event: CaptureResult | null, origin = location.origin): CaptureResult | null {
  if (!event) return null
  scrub(event.properties, origin)
  scrub(event.$set, origin)
  scrub(event.$set_once, origin)
  return event
}

export function initAnalytics() {
  if (!import.meta.env.PROD || !TOKEN || !HOST) {
    queue = null
    return
  }
  import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(TOKEN, {
        api_host: HOST,
        defaults: '2026-08-30',
        persistence: 'localStorage',
        respect_dnt: true,
        person_profiles: 'identified_only',
        autocapture: false,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        mask_personal_data_properties: true,
        before_send: (e) => beforeSend(e),
      })
      client = posthog
      for (const [name, props] of queue ?? []) posthog.capture(name, props)
      queue = null
    })
    .catch(() => {
      queue = null
    })
}

/** Count one use of a feature. Props must be counts, kinds or settings: no usernames, no game data. */
export function track(name: string, props?: Record<string, unknown>) {
  if (client) client.capture(name, props)
  else queue?.push([name, props])
}
