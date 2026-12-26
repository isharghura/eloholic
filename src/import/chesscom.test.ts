import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { convertChesscomGame, findLateGames, monthSettled, type ChesscomGame } from './chesscom'

const API = 'https://api.chess.com/pub/player'
const at = (s: string) => Date.parse(`${s}Z`)
const LISTED = at('2026-12-23T03:58:32')
const LAST = at('2026-12-23T21:38:02')

const pgn = (uuid: string, white: string, black: string, ended: number, extra = '') => {
  const [day, time] = new Date(ended).toISOString().slice(0, 19).split('T')
  return `[Event "Live Chess"]\n[White "${white}"]\n[Black "${black}"]\n${extra}[EndDate "${day.replaceAll('-', '.')}"]\n[EndTime "${time}"]\n[Link "https://www.chess.com/game/live/${uuid}"]\n\n1. e4 e5 1-0\n`
}
const game = (id: number, uuid: string, white: string, black: string, ended: number) =>
  ({ url: `https://www.chess.com/game/live/${id}`, uuid, end_time: ended / 1000, white: { username: white }, black: { username: black } }) as ChesscomGame
const stats = (ended: number) => ({ chess_rapid: { last: { date: ended / 1000 } }, chess960_daily: { last: { date: ended / 1000 + 999 } }, fide: 0 })

let asked: string[]
/** Answer chess.com requests from a table; anything not in it is a 404. */
function serve(pages: Record<string, unknown>) {
  asked = []
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace(`${API}/`, '')
    asked.push(path)
    if (!(path in pages)) return new Response('', { status: 404 })
    const body = pages[path]
    return new Response(typeof body === 'string' ? body : JSON.stringify(body))
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: at('2026-12-23T21:55:00'), toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('findLateGames', () => {
  const old = pgn('old', 'Me', 'Bob', LISTED)
  const fresh = pgn('new', 'Ann', 'Me', LAST)
  const found = game(190, 'new', 'Ann', 'Me', LAST)
  const NOW = at('2026-12-23T21:55:00')
  const MIN = 60_000
  /** Everything chess.com has when it answers afresh. */
  const upToDate = { 'me/stats': stats(LAST), 'me/games/2026/12/pgn': `${fresh}\n${old}`, 'ann/games/2026/12': { games: [found] } }

  it('asks only for stats when the list is up to date', async () => {
    serve({ 'me/stats': stats(LISTED) })
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [], behind: false })
    expect(asked).toEqual(['me/stats'])
  })

  it("takes a missing game from the opponent's list, with its usual id", async () => {
    serve({ ...upToDate, 'ann/games/2026/12': { games: [game(5, 'other', 'Ann', 'Zed', LAST - 5000), found] } })
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [found], behind: false })
  })

  it('leaves alone a late game that is already saved', async () => {
    serve(upToDate)
    expect(await findLateGames('me', LISTED, new Set([LAST]))).toMatchObject({ games: [], behind: false })
    expect(asked).toEqual(['me/stats'])
  })

  it("says it's behind when the game can't be found", async () => {
    serve({ 'me/stats': stats(LAST), 'me/games/2026/12/pgn': old })
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [], behind: true })
    serve({ 'me/stats': stats(LAST), 'me/games/2026/12/pgn': fresh, 'ann/games/2026/12': { games: [] } })
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [], behind: true })
  })

  it('ignores variants', async () => {
    serve({ ...upToDate, 'me/games/2026/12/pgn': `${fresh}\n${pgn('v', 'Cat', 'Me', LAST - 9000, '[Variant "Chess960"]\n')}` })
    expect((await findLateGames('me', LISTED, new Set())).behind).toBe(false)
    expect(asked).not.toContain('cat/games/2026/12')
  })

  it('looks in both months when the gap runs over the end of one', async () => {
    vi.setSystemTime(at('2027-01-01T03:00:00'))
    const dec = at('2026-12-31T23:00:00')
    const jan = at('2027-01-01T01:00:00')
    serve({
      'me/stats': stats(jan),
      'me/games/2027/01/pgn': pgn('b', 'Me', 'Bob', jan),
      'me/games/2026/12/pgn': pgn('a', 'Ann', 'Me', dec),
      'bob/games/2027/01': { games: [game(2, 'b', 'Me', 'Bob', jan)] },
      'ann/games/2026/12': { games: [game(1, 'a', 'Ann', 'Me', dec)] },
    })
    const late = await findLateGames('me', at('2026-12-31T12:00:00'), new Set())
    expect(late.games.map((g) => g.uuid)).toEqual(['b', 'a'])
    expect(late.behind).toBe(false)
  })

  it('never fails the import: no stats and no PGN means nothing to add', async () => {
    serve({})
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [], behind: false, lookups: { listNewest: LISTED } })
  })

  it('gives up on a gap too old to be a slow list', async () => {
    vi.setSystemTime(at('2026-12-27T00:00:00'))
    serve({ 'me/stats': stats(LAST) })
    expect(await findLateGames('me', LISTED, new Set())).toMatchObject({ games: [], behind: false })
    expect(asked).toEqual(['me/stats'])
  })

  // chess.com repeats an answer for about half an hour. Stats asked for after the game before this
  // one still say that game was the last, so they can't be what decides whether to look further.
  describe('answers chess.com would only repeat', () => {
    it('notes what it asked for, and when', async () => {
      serve(upToDate)
      expect((await findLateGames('me', LISTED, new Set())).lookups).toEqual({ listNewest: LISTED, statsAsked: NOW, pgnAsked: NOW, missing: undefined })
      serve({ 'me/stats': stats(LISTED) })
      expect((await findLateGames('me', LISTED, new Set())).lookups).toEqual({ listNewest: LISTED, statsAsked: NOW, missing: undefined })
    })

    it('asks for nothing more when the list has just moved on, so the rest stays fresh', async () => {
      serve(upToDate)
      const before = { listNewest: LISTED - 20 * MIN, statsAsked: NOW - 90 * MIN, pgnAsked: NOW - 90 * MIN }
      expect(await findLateGames('me', LISTED, new Set(), before)).toEqual({ games: [], behind: false, lookups: { ...before, listNewest: LISTED, missing: undefined } })
      expect(asked).toEqual([])
    })

    it('goes to the PGN when stats were asked for too lately to say', async () => {
      // As chess.com would answer: the stats it built 20 minutes ago, from before the game.
      serve({ ...upToDate, 'me/stats': stats(LISTED) })
      const late = await findLateGames('me', LISTED, new Set(), { listNewest: LISTED, statsAsked: NOW - 20 * MIN })
      expect(late).toMatchObject({ games: [found], behind: false, lookups: { statsAsked: NOW - 20 * MIN, pgnAsked: NOW } })
      expect(asked).toEqual(['me/games/2026/12/pgn', 'ann/games/2026/12'])
    })

    it('asks for stats again once chess.com will have rebuilt them', async () => {
      serve(upToDate)
      const late = await findLateGames('me', LISTED, new Set(), { listNewest: LISTED, statsAsked: NOW - 36 * MIN, pgnAsked: NOW - 36 * MIN })
      expect(late).toMatchObject({ games: [found], behind: false })
      expect(asked[0]).toBe('me/stats')
    })

    it("doesn't download the PGN twice in half an hour", async () => {
      serve(upToDate)
      const late = await findLateGames('me', LISTED, new Set(), { listNewest: LISTED, pgnAsked: NOW - 10 * MIN })
      expect(late).toMatchObject({ games: [], behind: true, lookups: { missing: LAST, pgnAsked: NOW - 10 * MIN } })
      expect(asked).toEqual(['me/stats'])
    })

    it('stays behind for a game it knows of, without asking again, until the game turns up', async () => {
      serve(upToDate)
      const before = { listNewest: LISTED, statsAsked: NOW - 5 * MIN, pgnAsked: NOW - 5 * MIN, missing: LAST }
      expect(await findLateGames('me', LISTED, new Set(), before)).toMatchObject({ games: [], behind: true, lookups: { missing: LAST } })
      // Saved from the opponent's list, or listed at last.
      expect(await findLateGames('me', LISTED, new Set([LAST]), before)).toMatchObject({ behind: false, lookups: { missing: undefined } })
      expect(await findLateGames('me', LAST, new Set(), before)).toMatchObject({ behind: false, lookups: { missing: undefined } })
      expect(asked).toEqual([])
    })

    it('tries the PGN again for a game it knows of, even when stats show nothing new', async () => {
      // An unrated game: stats never show it.
      serve({ ...upToDate, 'me/stats': stats(LISTED) })
      const late = await findLateGames('me', LISTED, new Set(), { listNewest: LISTED, missing: LAST })
      expect(late).toMatchObject({ games: [found], behind: false, lookups: { missing: undefined } })
    })
  })
})

it('counts a month as settled two days after it ends', () => {
  const dec = `${API}/me/games/2026/12`
  expect(monthSettled(dec, at('2026-12-31T23:00:00'))).toBe(false)
  expect(monthSettled(dec, at('2027-01-02T12:00:00'))).toBe(false)
  expect(monthSettled(dec, at('2027-01-03T00:00:01'))).toBe(true)
})

describe('convertChesscomGame', () => {
  const SAMPLE_PGN = '[Event "Live Chess"]\n[White "Alice"]\n[Black "Bob"]\n[ECO "C20"]\n\n1. e4 e5 2. Nf3 Nc6 1-0\n'
  const END_TIME = 1_798_000_000

  function makeGame(overrides: Partial<ChesscomGame> = {}): ChesscomGame {
    return {
      url: 'https://www.chess.com/game/live/100001',
      pgn: SAMPLE_PGN,
      time_control: '600',
      time_class: 'rapid',
      end_time: END_TIME,
      rated: true,
      rules: 'chess',
      accuracies: { white: 88.5, black: 74.2 },
      white: { username: 'Alice', rating: 1500, result: 'win' },
      black: { username: 'Bob', rating: 1480, result: 'resigned' },
      ...overrides,
    }
  }

  it.each([
    {
      label: 'white win',
      user: 'alice',
      whiteResult: 'win',
      blackResult: 'resigned',
      expected: { result: '1-0', userColor: 'white', userResult: 'win' },
    },
    {
      label: 'white loss',
      user: 'alice',
      whiteResult: 'checkmated',
      blackResult: 'win',
      expected: { result: '0-1', userColor: 'white', userResult: 'loss' },
    },
    {
      label: 'white draw',
      user: 'alice',
      whiteResult: 'agreed',
      blackResult: 'agreed',
      expected: { result: '1/2-1/2', userColor: 'white', userResult: 'draw' },
    },
    {
      label: 'black win',
      user: 'bob',
      whiteResult: 'timeout',
      blackResult: 'win',
      expected: { result: '0-1', userColor: 'black', userResult: 'win' },
    },
    {
      label: 'black loss',
      user: 'bob',
      whiteResult: 'win',
      blackResult: 'abandoned',
      expected: { result: '1-0', userColor: 'black', userResult: 'loss' },
    },
    {
      label: 'black draw',
      user: 'bob',
      whiteResult: 'stalemate',
      blackResult: 'stalemate',
      expected: { result: '1/2-1/2', userColor: 'black', userResult: 'draw' },
    },
  ])('records $label with the right result and perspective', ({ user, whiteResult, blackResult, expected }) => {
    const g = makeGame({
      white: { username: 'Alice', rating: 1500, result: whiteResult },
      black: { username: 'Bob', rating: 1480, result: blackResult },
    })
    expect(convertChesscomGame(g, user)).toMatchObject(expected)
  })

  it.each([
    ['checkmated', 'checkmate'],
    ['resigned', 'resignation'],
    ['timeout', 'time'],
    ['abandoned', 'abandoned'],
  ])('maps decisive ending %s to %s regardless of winner', (loserResult, expected) => {
    const whiteWins = makeGame({
      white: { username: 'Alice', rating: 1500, result: 'win' },
      black: { username: 'Bob', rating: 1480, result: loserResult },
    })
    const blackWins = makeGame({
      white: { username: 'Alice', rating: 1500, result: loserResult },
      black: { username: 'Bob', rating: 1480, result: 'win' },
    })
    expect(convertChesscomGame(whiteWins, 'alice')?.termination).toBe(expected)
    expect(convertChesscomGame(blackWins, 'alice')?.termination).toBe(expected)
  })

  it.each([
    ['agreed', 'agreement'],
    ['repetition', 'repetition'],
    ['stalemate', 'stalemate'],
    ['insufficient', 'insufficient material'],
    ['50move', '50-move rule'],
    ['timevsinsufficient', 'time vs insufficient material'],
  ])('maps draw ending %s to %s', (drawResult, expected) => {
    const g = makeGame({
      white: { username: 'Alice', rating: 1500, result: drawResult },
      black: { username: 'Bob', rating: 1480, result: drawResult },
    })
    const record = convertChesscomGame(g, 'alice')
    expect(record?.result).toBe('1/2-1/2')
    expect(record?.userResult).toBe('draw')
    expect(record?.termination).toBe(expected)
  })

  it('passes through unknown result codes and uses * when no outcome matches', () => {
    const g = makeGame({
      white: { username: 'Alice', rating: 1500, result: 'kingofthehill' },
      black: { username: 'Bob', rating: 1480, result: 'kingofthehill' },
    })
    const record = convertChesscomGame(g, 'alice')
    expect(record?.result).toBe('*')
    expect(record?.termination).toBe('kingofthehill')
    // Neither a win nor a loss, so it stays out of the stats.
    expect(record?.userResult).toBeUndefined()
    expect(convertChesscomGame(g, 'bob')?.userResult).toBeUndefined()
  })

  it('matches usernames regardless of letter case', () => {
    const asWhite = convertChesscomGame(makeGame(), 'aLiCe')
    expect(asWhite).toMatchObject({
      id: 'chesscom:100001',
      owner: 'chesscom:alice',
      userColor: 'white',
      userResult: 'win',
      white: { name: 'Alice', rating: 1500 },
      black: { name: 'Bob', rating: 1480 },
    })

    const asBlack = convertChesscomGame(makeGame(), 'BOB')
    expect(asBlack).toMatchObject({
      id: 'chesscom:100001',
      owner: 'chesscom:bob',
      userColor: 'black',
      userResult: 'loss',
    })
  })

  it('leaves userColor and userResult undefined when the username did not play', () => {
    const record = convertChesscomGame(makeGame(), 'charlie')
    expect(record?.userColor).toBeUndefined()
    expect(record?.userResult).toBeUndefined()
  })

  it('populates record metadata and namespaces friend imports separately', () => {
    const own = convertChesscomGame(makeGame(), 'Alice')
    expect(own).toMatchObject({
      id: 'chesscom:100001',
      platform: 'chesscom',
      owner: 'chesscom:alice',
      url: 'https://www.chess.com/game/live/100001',
      timeClass: 'rapid',
      timeControl: '600',
      rated: true,
      date: END_TIME * 1000,
      eco: 'C20',
      pgn: SAMPLE_PGN,
      plies: 4,
      platformAccuracy: { white: 88.5, black: 74.2 },
    })

    const friend = convertChesscomGame(makeGame(), 'Bob', true)
    expect(friend?.owner).toBe('friend:chesscom:bob')
    expect(friend?.id).toBe('friend:chesscom:bob:100001')
  })

  it('returns null for chess variants and games without a PGN', () => {
    expect(convertChesscomGame(makeGame({ rules: 'chess960' }), 'alice')).toBeNull()
    expect(convertChesscomGame(makeGame({ rules: 'bughouse' }), 'alice')).toBeNull()
    expect(convertChesscomGame(makeGame({ pgn: undefined }), 'alice')).toBeNull()
    expect(convertChesscomGame(makeGame({ pgn: '' }), 'alice')).toBeNull()
  })
})
