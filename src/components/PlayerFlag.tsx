import type { PlayerProfile } from '../import/profiles'

/** A player's country flag, when they have set one. The size comes from `className`. */
export function PlayerFlag({ profile, className }: { profile: PlayerProfile; className: string }) {
  if (!profile.flag) return null
  return (
    <img
      src={`/flags/${profile.flag}.svg`}
      alt={profile.country}
      title={profile.country}
      className={`shrink-0 rounded-[2px] object-cover ring-1 ring-black/10 ${className}`}
    />
  )
}
