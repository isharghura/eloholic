import { useSettings } from '../settings'

export type SoundName =
  | 'move'
  | 'capture'
  | 'check'
  | 'castle'
  | 'promote'
  | 'gameEnd'
  | 'error'
  | 'correct'
  | 'notify'
  | 'victory'
  | 'defeat'
  | 'draw'
  | 'lowTime'

/**
 * Eloholic's own set (public/sounds), generated from scratch by scripts/sounds:
 * wooden piece knocks for moves, a sharp "ta-TAK" double hit for check,
 * and short marimba notes for everything else.
 * A mating move plays the check sound; the result sound follows it in Play.
 * Wrong moves stay silent.
 */
const FILES: Record<SoundName, string | null> = {
  move: 'move',
  capture: 'capture',
  check: 'check',
  castle: 'castle',
  promote: 'promote',
  gameEnd: 'check',
  error: null,
  correct: 'start',
  notify: 'start',
  victory: 'checkmate',
  defeat: 'defeat',
  draw: 'draw',
  lowTime: 'lowtime',
}

let ctx: AudioContext | null = null
let master: GainNode | null = null
const buffers = new Map<string, Promise<AudioBuffer | null>>()

/** Shared context → volume → speakers. */
function audio(): { ctx: AudioContext; master: GainNode } {
  if (!ctx || !master) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    master = ctx.createGain()
    master.connect(ctx.destination)
  }
  return { ctx, master }
}

/**
 * Browsers only start audio during a user gesture: call this on taps and key presses. iPhones don't count
 * the start of a touch, and stop the audio again after a call or a locked screen, so once isn't enough.
 */
export function unlockAudio() {
  const { ctx } = audio()
  if (ctx.state === 'running') return
  ctx.resume().catch(() => {})
  preloadSounds()
}

function load(file: string): Promise<AudioBuffer | null> {
  let p = buffers.get(file)
  if (!p) {
    const { ctx } = audio()
    p = fetch(`/sounds/${file}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => {
        // Let a later call try again (e.g. after a flaky connection).
        buffers.delete(file)
        return null
      })
    buffers.set(file, p)
  }
  return p
}

/** Preload the move sounds so the first move isn't silent. */
export function preloadSounds() {
  for (const f of ['move', 'capture', 'check', 'castle']) load(f)
}

export async function playSound(name: SoundName) {
  const { sound, volume } = useSettings.getState()
  const file = FILES[name]
  if (!sound || volume <= 0 || !file) return
  const { ctx, master } = audio()
  if (ctx.state !== 'running') await ctx.resume().catch(() => {})
  master.gain.value = volume
  const buffer = await load(file)
  if (!buffer) return
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.connect(master)
  src.start()
}

/** Pick the sound for a move from its SAN. */
export function soundForSan(san: string): SoundName {
  if (san.includes('#')) return 'gameEnd'
  if (san.includes('+')) return 'check'
  if (san.startsWith('O-O')) return 'castle'
  if (san.includes('=')) return 'promote'
  if (san.includes('x')) return 'capture'
  return 'move'
}
