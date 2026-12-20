import { describe, expect, it } from 'vitest'
import { profilePlatform } from './useProfile'

const pgn = (site: string) => `[Event "Live Chess"]\n[Site "${site}"]\n\n1. e4 e5 *`

describe('profilePlatform', () => {
  it('keeps an imported game’s platform', () => {
    expect(profilePlatform({ platform: 'lichess', pgn: pgn('Chess.com') })).toBe('lichess')
  })
  it('reads a pasted or shared PGN’s Site header', () => {
    expect(profilePlatform({ platform: 'pgn', pgn: pgn('Chess.com') })).toBe('chesscom')
    expect(profilePlatform({ platform: 'pgn', pgn: pgn('https://www.chess.com/game/live/1') })).toBe('chesscom')
    expect(profilePlatform({ platform: 'pgn', pgn: pgn('https://lichess.org/abcd1234') })).toBe('lichess')
  })
  it('looks nothing up for other sites', () => {
    expect(profilePlatform({ platform: 'pgn', pgn: pgn('FIDE World Cup') })).toBe('pgn')
    expect(profilePlatform({ platform: 'pgn', pgn: '1. e4 e5 *' })).toBe('pgn')
  })
})
