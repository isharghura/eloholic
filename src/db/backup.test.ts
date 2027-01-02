import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, SETTINGS_VERSION, type Settings } from '../settings'
import { mergeSettings, settingsToCarry } from './backup'

const me = { platform: 'chesscom', username: 'me' } as const
const friend = { platform: 'lichess', username: 'friend' } as const
const old: Settings = { ...DEFAULT_SETTINGS, accounts: [me], friends: [friend], uiTheme: 'light', boardTheme: 'green', puzzleRating: 1730, lichessToken: 'lip_secret', threads: 3, pace: 'slow', reminders: true }

describe('settings in a backup', () => {
  it('leave out the lichess token and what fits one device', () => {
    const carried = settingsToCarry(old) as Record<string, unknown>
    expect(carried.accounts).toEqual([me])
    expect(carried.puzzleRating).toBe(1730)
    for (const key of ['lichessToken', 'threads', 'hash', 'pace', 'reminders']) expect(carried).not.toHaveProperty(key)
    expect(JSON.stringify(carried)).not.toContain('lip_secret')
  })

  it('a browser with no accounts takes them whole', () => {
    const got = mergeSettings(DEFAULT_SETTINGS, settingsToCarry(old))
    expect(got).toMatchObject({ accounts: [me], friends: [friend], uiTheme: 'light', boardTheme: 'green', puzzleRating: 1730 })
    expect(got).not.toHaveProperty('threads')
  })

  it('a browser that is set up keeps its own and gains the accounts it lacks', () => {
    const other = { platform: 'lichess', username: 'me2' } as const
    const mine: Settings = { ...DEFAULT_SETTINGS, accounts: [other, me], uiTheme: 'dark' }
    expect(mergeSettings(mine, settingsToCarry(old))).toEqual({ accounts: [other, me], friends: [friend] })
  })

  it('an older backup cannot turn best-move arrows off: they were off by default then', () => {
    const before = settingsToCarry({ ...old, showBestArrow: false, showReplyArrow: false })
    const got = mergeSettings(DEFAULT_SETTINGS, before, 11)
    expect(got).not.toHaveProperty('showBestArrow')
    expect(got).toMatchObject({ showReplyArrow: false, uiTheme: 'light' })
    // One made since then says what was chosen.
    expect(mergeSettings(DEFAULT_SETTINGS, before, SETTINGS_VERSION)).toMatchObject({ showBestArrow: false })
  })

  it('ignores a file with no settings, or with nonsense in them', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, undefined)).toEqual({})
    const got = mergeSettings(DEFAULT_SETTINGS, { accounts: [{ platform: 'pgn', username: 'x' }, 'me', me], volume: 'loud', uiTheme: 'light', lichessToken: 'lip_other', made: 'up' })
    expect(got).toEqual({ accounts: [me], friends: [], uiTheme: 'light' })
  })
})
