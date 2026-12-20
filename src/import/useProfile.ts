import { useEffect, useState } from 'react'
import type { GameRecord } from '../db/db'
import { playerProfile, type PlayerProfile } from './profiles'

/**
 * Where to look a game's players up. A pasted or shared PGN has no platform of its
 * own, but its Site header usually says chess.com or lichess.
 */
export function profilePlatform(game: Pick<GameRecord, 'platform' | 'pgn'>): GameRecord['platform'] {
  if (game.platform !== 'pgn') return game.platform
  const site = /\[Site "(?:https?:\/\/)?(?:www\.)?([^"/]+)/i.exec(game.pgn)?.[1]?.toLowerCase()
  return site === 'chess.com' ? 'chesscom' : site === 'lichess.org' ? 'lichess' : 'pgn'
}

/** A player's chess.com or lichess profile (picture, flag); empty until it loads or if there is none. */
export function usePlayerProfile(platform: GameRecord['platform'], name: string): PlayerProfile {
  const [profile, setProfile] = useState<{ key: string; profile: PlayerProfile } | null>(null)
  const key = `${platform}:${name}`
  useEffect(() => {
    let live = true
    playerProfile(platform, name).then((p) => live && setProfile({ key, profile: p }))
    return () => {
      live = false
    }
  }, [platform, name, key])
  return profile?.key === key ? profile.profile : {}
}
