import { useEffect, useMemo, useState } from 'react'
import type { GameRecord } from '../db/db'
import { isBotGame } from './owner'
import { playerProfile, savedProfile, type PlayerProfile } from './profiles'

/**
 * Where to look a game's players up. A pasted or shared PGN has no platform of its
 * own, but its Site header usually says chess.com or lichess.
 */
export function profilePlatform(game: Pick<GameRecord, 'platform' | 'pgn'>): GameRecord['platform'] {
  if (game.platform !== 'pgn') return game.platform
  const site = /\[Site "(?:https?:\/\/)?(?:www\.)?([^"/]+)/i.exec(game.pgn)?.[1]?.toLowerCase()
  return site === 'chess.com' ? 'chesscom' : site === 'lichess.org' ? 'lichess' : 'pgn'
}

/**
 * Where to look one of a game's players up. A bot is on no platform: chess.com's are called
 * "Martin" or "Nelson", and looking those up finds a real member's picture.
 */
export function playerPlatform(game: Pick<GameRecord, 'id' | 'url' | 'platform' | 'pgn' | 'white' | 'black' | 'userColor'>, color: 'white' | 'black'): GameRecord['platform'] {
  return isBotGame(game) && color !== game.userColor ? 'pgn' : profilePlatform(game)
}

/**
 * A player's chess.com or lichess profile (picture, flag); empty until it loads or if there is none.
 * With `wait`, only a saved one is given: nothing is looked up yet.
 */
export function usePlayerProfile(platform: GameRecord['platform'], name: string, wait = false): PlayerProfile {
  const key = `${platform}:${name}`
  // Read straight away, so a picture seen before doesn't blink in.
  const saved = useMemo(() => savedProfile(platform, name), [platform, name])
  const [profile, setProfile] = useState<{ key: string; profile: PlayerProfile } | null>(null)
  useEffect(() => {
    if (saved || wait) return
    let live = true
    playerProfile(platform, name).then((p) => live && setProfile({ key, profile: p }))
    return () => {
      live = false
    }
  }, [platform, name, key, saved, wait])
  return saved ?? (profile?.key === key ? profile.profile : {})
}
