import { useSeen } from '../lib/seen'
import { addDays, loadLog, type DailyLog } from '../puzzles/daily'
import { DEFAULT_SETTINGS, SETTINGS_VERSION, useSettings, type Account, type Settings } from '../settings'
import { exportData, importData, type BackupData } from './db'

/**
 * A backup file: the database, plus what the browser keeps outside it (your accounts and
 * settings, which games you've opened, the daily puzzle's days). Without that second part a
 * move to another browser, or to the site's new address, arrives with your games but not you.
 */

/** Settings that stay behind: the lichess token is a secret, the rest fit one device or one address. */
const LEFT_OUT = ['lichessToken', 'threads', 'hash', 'pace', 'reminders'] as const
type Carried = Omit<Settings, (typeof LEFT_OUT)[number]>

/** Backups made before they said which version their settings are from. */
const UNMARKED_VERSION = 11

interface Local {
  settings: Carried
  /** The version of those settings (SETTINGS_VERSION when the file was made). */
  settingsVersion?: number
  seen: { ids: string[]; since: number }
  daily: DailyLog
}

export function settingsToCarry(s: Settings): Carried {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!(LEFT_OUT as readonly string[]).includes(key)) out[key] = s[key as keyof Settings]
  }
  return out as unknown as Carried
}

const isAccount = (a: unknown): a is Account => {
  const x = a as Account | null
  return !!x && (x.platform === 'chesscom' || x.platform === 'lichess') && typeof x.username === 'string' && x.username !== ''
}
const accountsIn = (v: unknown): Account[] => (Array.isArray(v) ? v.filter(isAccount) : [])
const withNew = (mine: Account[], theirs: Account[]) => [
  ...mine,
  ...theirs.filter((t) => !mine.some((m) => m.platform === t.platform && m.username === t.username)),
]

/**
 * This browser's settings after importing a backup's. A browser with no accounts takes the
 * backup's settings whole: it's a new device, or the site's new address. One that's set up
 * keeps its own and only gains the accounts and friends it lacks. `version` is the version the
 * backup's settings are from.
 */
export function mergeSettings(mine: Settings, theirs: unknown, version = SETTINGS_VERSION): Partial<Settings> {
  if (!theirs || typeof theirs !== 'object') return {}
  const from = theirs as Record<string, unknown>
  const accounts = withNew(mine.accounts, accountsIn(from.accounts))
  const friends = withNew(mine.friends, accountsIn(from.friends))
  if (mine.accounts.length > 0) return { accounts, friends }
  const out: Record<string, unknown> = {}
  for (const [key, own] of Object.entries(settingsToCarry(DEFAULT_SETTINGS))) {
    // Before version 12 best-move arrows were off by default: such a file's "off" isn't a choice
    // to bring along (see migrateSettings).
    if (key === 'showBestArrow' && version < 12) continue
    // Only settings this version knows, with a value of the right kind.
    if (typeof from[key] === typeof own && !Array.isArray(own)) out[key] = from[key]
  }
  return { ...out, accounts, friends } as Partial<Settings>
}

function importLocal(local: unknown) {
  if (!local || typeof local !== 'object') return
  const { settings, settingsVersion, seen, daily } = local as Partial<Local>
  const fresh = useSettings.getState().accounts.length === 0
  useSettings.setState(mergeSettings(useSettings.getState(), settings, typeof settingsVersion === 'number' ? settingsVersion : UNMARKED_VERSION))
  if (seen && Array.isArray(seen.ids)) {
    const theirs = seen.ids.filter((id) => typeof id === 'string')
    const mine = useSeen.getState()
    const ids = [...mine.ids, ...theirs.filter((id) => !mine.ids.includes(id))].slice(0, 500)
    // A set-up browser keeps its own starting day; a new one would otherwise count every older game as opened.
    useSeen.setState({ ids, since: fresh && typeof seen.since === 'number' ? seen.since : mine.since })
  }
  if (daily && typeof daily === 'object') addDays(daily)
}

export async function exportBackup(): Promise<Blob> {
  const local: Local = {
    settings: settingsToCarry(useSettings.getState()),
    settingsVersion: SETTINGS_VERSION,
    seen: { ids: useSeen.getState().ids, since: useSeen.getState().since },
    daily: loadLog(),
  }
  const data: BackupData = { ...(await exportData()), local }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export async function importBackup(file: File) {
  const data = JSON.parse(await file.text()) as Partial<BackupData>
  await importData(data)
  importLocal(data.local)
}
