import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { EngineFlavor } from './engine/types'
import type { Platform } from './db/db'
import type { MaiaModel } from './maia/models'
import { isHandheld } from './lib/device'

export interface Account {
  platform: Exclude<Platform, 'pgn'>
  username: string
}

/** How fast a review plays through the game. */
export type Pace = 'slow' | 'normal' | 'fast'

export interface Settings {
  accounts: Account[]
  /** Friends whose games are imported for the Compare page (kept apart from yours). */
  friends: Account[]
  engine: EngineFlavor
  /**
   * Analysis strength: the depth a game review searches every position to. The live
   * engine goes LIVE_EXTRA_DEPTH further; it only shows lines, it never relabels a
   * reviewed move.
   */
  analysisDepth: number
  /** Depth for background reviews of many games (stats & puzzles). */
  batchDepth: number
  liveLines: number
  threads: number
  hash: number
  boardTheme: string
  pieceSet: string
  coordinates: boolean
  animationMs: number
  /** Null until one is chosen: then it goes by the device (see usePace). */
  pace: Pace | null
  uiTheme: 'dark' | 'light'
  /** Move and game sounds. */
  sound: boolean
  volume: number
  /**
   * A blue arrow for the engine's best move: in a line you explore in a review, on the analysis
   * board and after a puzzle. Never on the game's own positions in a review, where it would give
   * the answer away, so there's nothing for "off" to protect: it's on unless you turn it off.
   */
  showBestArrow: boolean
  /** In a review, a red arrow for the opponent's best reply to a bad move of yours. */
  showReplyArrow: boolean
  /** In a review, an orange arrow for what a move of the game threatens, protects or looks at. */
  showPointArrow: boolean
  importLimit: number
  /** Optional lichess personal API token (no scopes needed), kept in this browser only. */
  lichessToken: string
  puzzleRating: number
  puzzleGames: number
  /** Show Maia's human-move predictions on the review page (downloads the model on first use). */
  humanMoves: boolean
  maiaModel: MaiaModel
  /** Rating used when the game has no ratings, or for the "custom" chip. */
  maiaRating: number
  /** Notify about new games to review (installed app only; see lib/reminders.ts). */
  reminders: boolean
}

/**
 * The default analysis strength's depth. Deeper was measured and isn't worth it
 * (2026-12-19, `npm run bench:depth` and `bench:classify`): depth 18 makes a review
 * take 2.5-3x as long and 20 about 4-5x, yet 18 matched chess.com's labels no
 * better than 16 (63% vs 64%). Labels that change with depth are mostly moves on
 * the edge between two labels: the same depth-22 search with another hash state
 * changes 19% of them.
 */
export const DEFAULT_DEPTH = 16
/** How much deeper than the review the live engine searches. */
export const LIVE_EXTRA_DEPTH = 6

const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2

export const DEFAULT_SETTINGS: Settings = {
  accounts: [],
  friends: [],
  engine: 'lite',
  analysisDepth: DEFAULT_DEPTH,
  batchDepth: 12,
  liveLines: 3,
  threads: Math.max(1, Math.min(8, cores - 1)),
  hash: 64,
  boardTheme: 'brown',
  pieceSet: 'cburnett',
  coordinates: true,
  animationMs: 200,
  pace: null,
  uiTheme: 'dark',
  sound: true,
  volume: 0.7,
  showBestArrow: true,
  showReplyArrow: true,
  showPointArrow: true,
  importLimit: 2000,
  lichessToken: '',
  puzzleRating: 1500,
  puzzleGames: 0,
  humanMoves: false,
  maiaModel: 'small',
  maiaRating: 1500,
  reminders: false,
}

/** The version saved settings are at. A change that old saved settings need fixing for raises it, with a step in migrateSettings. */
export const SETTINGS_VERSION = 12

/**
 * Settings saved by version `version`, brought up to date.
 * v2 added `friends`. v6 removed sound: drop the old sound settings.
 * v7 removed achievements: drop the pop-up setting.
 * v8 brought sound back (Eloholic's own set), on by default.
 * v9 merged review and live depth into one analysis strength, kept from the review depth.
 * v10 removed endgame tablebase lookups, and v11 lichess's opening scores: drop their settings.
 * v12 turns best-move arrows back on. They were off by default for a few days, and saved settings
 * can't tell that default from a choice. With them off a line explored in a review showed no arrow
 * for the best move, which looked broken, so everyone gets them back and can turn them off again.
 */
export function migrateSettings(state: unknown, version: number): Record<string, unknown> {
  const s = { ...(state as Record<string, unknown>) }
  s.analysisDepth ??= s.reviewDepth ?? DEFAULT_SETTINGS.analysisDepth
  delete s.reviewDepth
  delete s.liveDepth
  s.friends ??= []
  delete s.soundSet
  s.sound ??= DEFAULT_SETTINGS.sound
  s.volume ??= DEFAULT_SETTINGS.volume
  delete s.achievementPopups
  delete s.useTablebase
  delete s.useCloud
  if (version < 12) s.showBestArrow = true
  return s
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void
  addAccount: (a: Account) => void
  removeAccount: (a: Account) => void
  addFriend: (a: Account) => void
  removeFriend: (a: Account) => void
}

const norm = (a: Account): Account => ({ platform: a.platform, username: a.username.trim().toLowerCase() })
const same = (a: Account, b: Account) => a.platform === b.platform && a.username === b.username

export const useSettings = create<SettingsStore>()(
  persist(
    (set, get) => ({
      ...DEFAULT_SETTINGS,
      set: (patch) => set(patch),
      addAccount: (a) => {
        if (get().accounts.some((x) => same(x, norm(a)))) return
        set({ accounts: [...get().accounts, norm(a)] })
      },
      removeAccount: (a) => set({ accounts: get().accounts.filter((x) => !same(x, norm(a))) }),
      addFriend: (a) => {
        if (get().friends.some((x) => same(x, norm(a)))) return
        set({ friends: [...get().friends, norm(a)] })
      },
      removeFriend: (a) => set({ friends: get().friends.filter((x) => !same(x, norm(a))) }),
    }),
    {
      name: 'chess-analysis-settings',
      version: SETTINGS_VERSION,
      migrate: (state, version) => {
        localStorage.removeItem('achievements-seen')
        return migrateSettings(state, version) as unknown as SettingsStore
      },
    },
  ),
)

/** The chosen speed, or the device's own: a phone plays a review quickly, a computer leaves time to read the board. */
export const usePace = (): Pace => useSettings((s) => s.pace) ?? (isHandheld() ? 'fast' : 'normal')

export const accountKey = (a: Account) => `${a.platform}:${a.username}`

export const siteName = (p: Account['platform']) => (p === 'chesscom' ? 'chess.com' : 'lichess')

/** The site you have no account on yet, when all your accounts are on the other one. */
export function otherPlatform(accounts: Account[]): Account['platform'] | null {
  const sites = new Set(accounts.map((a) => a.platform))
  if (sites.size !== 1) return null
  return sites.has('chesscom') ? 'lichess' : 'chesscom'
}
