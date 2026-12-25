import type { GameRecord, Platform } from '../db/db'

/**
 * Who a stored game belongs to. Your own accounts own `chesscom:<user>`;
 * a friend's games are kept apart under `friend:chesscom:<user>`, with their
 * own game ids, so importing a friend never overwrites your copy of a game
 * the two of you played (your colour and result stay yours).
 */
export const FRIEND_PREFIX = 'friend:'

export const ownerKey = (platform: Exclude<Platform, 'pgn'>, username: string, friend = false) =>
  `${friend ? FRIEND_PREFIX : ''}${platform}:${username.trim().toLowerCase()}`

export const gameKey = (platform: Exclude<Platform, 'pgn'>, platformId: string, owner: string) =>
  owner.startsWith(FRIEND_PREFIX) ? `${owner}:${platformId}` : `${platform}:${platformId}`

export const isFriendGame = (g: Pick<GameRecord, 'owner'>) => g.owner.startsWith(FRIEND_PREFIX)

/** chess.com's id of a game against one of its bots, from the game's link: a number, or a long id like 8bb611ec-0012-…. */
export const botGameId = (url?: string) => /^https?:\/\/(?:www\.)?chess\.com\/(?:analysis\/)?game\/computer\/([\w-]+)/.exec(url ?? '')?.[1]

/** Against a computer: one of chess.com's bots, lichess's Stockfish, or a bot here. */
export const isBotGame = (g: Pick<GameRecord, 'id' | 'url' | 'white' | 'black'>) =>
  g.id.startsWith('pgn:bot-') || !!botGameId(g.url) || [g.white, g.black].some((p) => /^Stockfish level \d$/.test(p.name))
