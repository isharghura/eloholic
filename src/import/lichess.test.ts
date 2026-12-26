import { describe, expect, it } from 'vitest'
import { convertLichessGame, type LichessGame } from './lichess'

const alice = { user: { name: 'Alice', id: 'alice' }, rating: 1500 }
const bob = { user: { name: 'Bob', id: 'bob' }, rating: 1600 }

const game = (over: Partial<LichessGame> = {}): LichessGame => ({
  id: 'abcd1234',
  rated: true,
  variant: 'standard',
  speed: 'blitz',
  createdAt: 1000,
  lastMoveAt: 2000,
  status: 'resign',
  players: { white: alice, black: bob },
  winner: 'white',
  moves: 'e4 e5 Nf3 Nc6',
  pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
  clock: { initial: 300, increment: 3 },
  ...over,
})

describe('convertLichessGame', () => {
  it('keeps the players, link, dates and length of a game', () => {
    expect(convertLichessGame(game(), 'alice')).toMatchObject({
      id: 'lichess:abcd1234',
      platform: 'lichess',
      owner: 'lichess:alice',
      url: 'https://lichess.org/abcd1234',
      white: { name: 'Alice', rating: 1500 },
      black: { name: 'Bob', rating: 1600 },
      termination: 'resignation',
      timeClass: 'blitz',
      rated: true,
      date: 2000,
      plies: 4,
    })
  })

  it.each([
    ['white', 'alice', '1-0', 'white', 'win'],
    ['white', 'bob', '1-0', 'black', 'loss'],
    ['black', 'alice', '0-1', 'white', 'loss'],
    ['black', 'bob', '0-1', 'black', 'win'],
    [undefined, 'alice', '1/2-1/2', 'white', 'draw'],
    [undefined, 'bob', '1/2-1/2', 'black', 'draw'],
  ] as const)('winner %s seen by %s is %s, %s, %s', (winner, username, result, userColor, userResult) => {
    expect(convertLichessGame(game({ winner }), username)).toMatchObject({ result, userColor, userResult })
  })

  it('ignores upper and lower case in the username', () => {
    expect(convertLichessGame(game(), 'aLiCe')).toMatchObject({ userColor: 'white', owner: 'lichess:alice' })
  })

  it('has no side or result for someone who did not play', () => {
    const g = convertLichessGame(game(), 'carol')
    expect(g).toMatchObject({ result: '1-0' })
    expect(g?.userColor).toBeUndefined()
    expect(g?.userResult).toBeUndefined()
  })

  it('writes the time control from the clock or the days per turn', () => {
    expect(convertLichessGame(game(), 'alice')?.timeControl).toBe('300+3')
    const daily = convertLichessGame(game({ speed: 'correspondence', clock: undefined, daysPerTurn: 2 }), 'alice')
    expect(daily).toMatchObject({ timeControl: '1/172800', timeClass: 'daily' })
    expect(convertLichessGame(game({ clock: undefined }), 'alice')?.timeControl).toBeUndefined()
  })

  it.each([
    ['a variant', { variant: 'chess960' }],
    ['an aborted game', { status: 'aborted' }],
    ['a game that never started', { status: 'noStart' }],
    ['a game with no moves', { moves: '' }],
  ])('skips %s', (_, over) => {
    expect(convertLichessGame(game(over), 'alice')).toBeNull()
  })

  it('names a computer opponent by its level', () => {
    const g = convertLichessGame(game({ players: { white: alice, black: { aiLevel: 3 } } }), 'alice')
    expect(g?.black.name).toBe('Stockfish level 3')
  })

  it("keeps a friend's copy apart from yours", () => {
    expect(convertLichessGame(game(), 'alice', true)).toMatchObject({
      id: 'friend:lichess:alice:abcd1234',
      owner: 'friend:lichess:alice',
    })
  })
})
