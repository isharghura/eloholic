/**
 * "New games to review" reminders, with no server: an installed app (Chrome, Edge,
 * Android) can ask the browser to wake its service worker about twice a day
 * (Periodic Background Sync). public/sw.js then checks your accounts' newest games
 * on chess.com and lichess and, if there are new ones, shows a notification and a
 * badge on the app icon. Browsers without it (Safari, Firefox) can't do this
 * without a push server, so the setting says so.
 */

const TAG = 'new-games'
const EVERY = 12 * 3600_000

interface PeriodicSync {
  register(tag: string, opts: { minInterval: number }): Promise<void>
  unregister(tag: string): Promise<void>
}
type WithPeriodicSync = ServiceWorkerRegistration & { periodicSync?: PeriodicSync }

export function remindersSupported(): boolean {
  return (
    'serviceWorker' in navigator &&
    'Notification' in window &&
    typeof ServiceWorkerRegistration !== 'undefined' &&
    'periodicSync' in ServiceWorkerRegistration.prototype
  )
}

/** Turn reminders on. Resolves to null when on, or to the reason they can't be. */
export async function enableReminders(): Promise<string | null> {
  if (!remindersSupported()) return "This browser can't check for games in the background. Chrome, Edge or Chrome on Android can."
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.'
  const reg = (await navigator.serviceWorker.ready) as WithPeriodicSync
  try {
    const status = await navigator.permissions.query({ name: 'periodic-background-sync' as PermissionName })
    if (status.state !== 'granted') return 'Background checks only work once Eloholic is installed as an app: use the install button in the address bar (or Add to Home Screen), then turn this on there.'
  } catch {
    // Older Chrome doesn't list the permission; registering will say if it's refused.
  }
  try {
    await reg.periodicSync!.register(TAG, { minInterval: EVERY })
  } catch {
    return 'The browser refused background checks. Install Eloholic as an app, then try again.'
  }
  return null
}

export async function disableReminders(): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  const reg = (await navigator.serviceWorker.ready) as WithPeriodicSync
  await reg.periodicSync?.unregister(TAG).catch(() => {})
}

/** The number on the installed app's icon: your games not opened yet. */
export function setGamesBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (n > 0) nav.setAppBadge?.(n).catch(() => {})
  else nav.clearAppBadge?.().catch(() => {})
}
