import { beforeEach, expect, it, vi } from 'vitest'
import type { GameRecord } from '../db/db'
import type { Account } from '../settings'
import { openGame } from './openGame'
import { savePastedGame } from './pasted'
import { pgnHeaders } from './pgn'

const games = new Map<string, GameRecord>()
const reviews = new Set<string>()
const rows = (list: GameRecord[]) => ({
  reverse: () => rows([...list].reverse()),
  filter: (f: (g: GameRecord) => boolean) => rows(list.filter(f)),
  first: async () => list[0],
  primaryKeys: async () => list.map((g) => g.id),
})
vi.mock('../db/db', () => ({
  db: {
    games: {
      get: async (id: string) => games.get(id),
      put: async (g: GameRecord) => void games.set(g.id, g),
      bulkDelete: async (ids: string[]) => ids.forEach((id) => games.delete(id)),
      where: () => ({
        equals: (platform: string) => rows([...games.values()].filter((g) => g.platform === platform)),
        between: ([owner]: [string]) => rows([...games.values()].filter((g) => g.owner === owner).sort((a, b) => a.date - b.date)),
      }),
    },
    analyses: { bulkDelete: async (ids: string[]) => ids.forEach((id) => reviews.delete(id)) },
    digests: { bulkDelete: async () => {} },
    transaction: async (_mode: string, _tables: unknown[], fn: () => Promise<void>) => fn(),
  },
}))

const ME: Account[] = [{ platform: 'chesscom', username: 'alice' }]
const botPgn = (link = 'https://www.chess.com/analysis/game/computer/123/review?move=9') => `[Event "Play vs Bot"]
[Site "Chess.com"]
[White "Some-Knight-BOT"]
[Black "Alice"]
[Result "0-1"]
[UTCDate "2026.12.25"]
[UTCTime "03:23:25"]
[WhiteElo "1800"]
[BlackElo "400"]
[TimeControl "?"]
[Termination "Alice won by checkmate"]
[Link "${link}"]

1. f3 e5 2. g4 Qh4# 0-1`
/** As the extension reads it off chess.com's game page: no link, only the UTC day, and the lines tried on the board in brackets. */
const pagePgn = `[Event "Play vs Bot"]
[Site "Chess.com"]
[Date "2099.01.01"]
[White "Some-Knight-BOT"]
[Black "Alice"]
[Result "0-1"]
[TimeControl "?"]
[Termination "Alice won by resignation"]

1. f3 (1. d4) 1... e5 2. g4 Nc6 {[%c_effect
e8;square;e8;type;Winner;animated;true]}
(2... Nc6 3. h4) 0-1`
const played = (id: string, date: number, rating: number) =>
  games.set(id, { id, platform: 'chesscom', owner: 'chesscom:alice', userColor: 'white', white: { name: 'Alice', rating }, black: { name: 'Bob', rating: 9 }, date } as GameRecord)

beforeEach(() => {
  games.clear()
  reviews.clear()
})

it('saves a bot game you played as yours', async () => {
  const g = await savePastedGame(botPgn(), ME)
  expect(g).toMatchObject({
    id: 'chesscom:computer-123',
    platform: 'chesscom',
    owner: 'chesscom:alice',
    userColor: 'black',
    userResult: 'win',
    rated: false,
    timeClass: 'unknown',
    termination: 'checkmate',
  })
  expect(games.get(g.id)).toBe(g)
})

it("takes your rating from your newest game, not the PGN's", async () => {
  played('chesscom:2', 2000, 1407)
  played('chesscom:1', 1000, 1200)
  const g = await savePastedGame(botPgn(), ME)
  expect([g.white.rating, g.black.rating]).toEqual([1800, 1407])
  expect(pgnHeaders(g.pgn)).toMatchObject({ WhiteElo: '1800', BlackElo: '1407' })
})

it('leaves your rating out when no other game has one', async () => {
  const g = await savePastedGame(botPgn(), ME)
  expect(g.black.rating).toBeUndefined()
  expect(pgnHeaders(g.pgn)).not.toHaveProperty('BlackElo')
})

it('keeps one copy however often you paste it', async () => {
  // Before the account was added it was nobody's.
  const before = await savePastedGame(botPgn(), [])
  reviews.add(before.id)
  const g = await savePastedGame(botPgn(), ME)
  expect(await savePastedGame(botPgn('https://www.chess.com/game/computer/123'), ME)).toBe(g)
  expect([...games.keys()]).toEqual([g.id])
  expect(reviews.size).toBe(0)
})

it("keeps other people's bot games and your own live games as plain PGNs", async () => {
  const other = await savePastedGame(botPgn(), [{ platform: 'chesscom', username: 'bob' }, { platform: 'lichess', username: 'alice' }])
  const live = await savePastedGame(botPgn('https://www.chess.com/game/live/123'), ME)
  for (const g of [other, live]) expect(g).toMatchObject({ platform: 'pgn', owner: '', black: { rating: 400 } })
  expect(other.userColor ?? live.userColor).toBeUndefined()
})

it('tells apart bot games linked by a long id', async () => {
  const link = (id: string) => `https://www.chess.com/game/computer/${id}-0012-11f2-b2fe-5b5edc837eda`
  const ids = []
  for (const id of ['8bb611ec', '8c0d7f1e', 'e41b2a90']) ids.push((await savePastedGame(botPgn(link(id)), ME)).id)
  expect(ids).toEqual(['8bb611ec', '8c0d7f1e', 'e41b2a90'].map((id) => `chesscom:computer-${id}-0012-11f2-b2fe-5b5edc837eda`))
})

it("isn't mistaken for the live game with the same number", async () => {
  await savePastedGame(botPgn('https://www.chess.com/game/computer/123'), ME)
  vi.stubGlobal('fetch', async () => new Response('{"archives":[]}'))
  await expect(openGame('chesscom', '123', { accounts: ME })).rejects.toThrow("isn't in chess.com's archive")
  vi.unstubAllGlobals()
})

it('opens a bot game from the extension as yours', async () => {
  const { game, from } = await openGame('chesscom', 'computer-123', { accounts: ME, pgn: pagePgn })
  expect(from).toBe('page')
  expect(game).toMatchObject({
    id: 'chesscom:computer-123',
    owner: 'chesscom:alice',
    userResult: 'win',
    url: 'https://www.chess.com/game/computer/123',
    plies: 4,
  })
  expect(game.date).toBeLessThanOrEqual(Date.now())
  expect(game.pgn).toMatch(/\n1\. f3 e5 2\. g4 Nc6 0-1$/)
  expect(await openGame('chesscom', 'computer-123', { accounts: ME })).toEqual({ game, from: 'here' })
})

it('knows a bot game by the page it was opened from, not by the link in its PGN', async () => {
  // chess.com's analysis page gives the game another id.
  const analysisPgn = botPgn('https://www.chess.com/game/computer/8bb611ec-0012-11f2-b2fe-5b5edc837eda')
  const open = (accounts: Account[], pgn: string) => openGame('chesscom', 'computer-123', { accounts, pgn })
  const others = await open([], pagePgn)
  expect((await open([], analysisPgn)).game).toBe(others.game)
  const { game } = await open(ME, analysisPgn)
  expect([...games.keys()]).toEqual(['chesscom:computer-123'])
  expect(pgnHeaders(game.pgn).Link).toBe('https://www.chess.com/game/computer/123')
})

it("says what to do when a bot game's link comes without its moves", async () => {
  await expect(openGame('chesscom', 'computer-123', { accounts: ME })).rejects.toThrow("Paste the game's PGN")
})

it.each([
  ['Alice won on time', 'time'],
  ['Alice won by resignation', 'resignation'],
  ['Alice won - game abandoned', 'abandoned'],
  ['Game drawn by repetition', 'repetition'],
  ['Game drawn by timeout vs insufficient material', 'time vs insufficient material'],
])('names the ending like an imported game: %s', async (said, name) => {
  expect((await savePastedGame(botPgn().replace('Alice won by checkmate', said), ME)).termination).toBe(name)
})
