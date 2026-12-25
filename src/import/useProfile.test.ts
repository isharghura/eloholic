import { describe, expect, it } from 'vitest'
import { playerPlatform, profilePlatform } from './useProfile'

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

describe('playerPlatform', () => {
  const game = { id: 'chesscom:computer-1', url: 'https://www.chess.com/game/computer/1', platform: 'chesscom', pgn: '', white: { name: 'me' }, black: { name: 'Martin' }, userColor: 'white' } as const
  it('never looks a bot up', () => {
    expect(playerPlatform(game, 'white')).toBe('chesscom')
    expect(playerPlatform(game, 'black')).toBe('pgn')
  })
  it('looks both players of a normal game up', () => {
    const live = { ...game, id: 'chesscom:1', url: 'https://www.chess.com/game/live/1' }
    expect(playerPlatform(live, 'black')).toBe('chesscom')
  })
})
