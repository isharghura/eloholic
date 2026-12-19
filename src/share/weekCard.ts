import type { WeekReport } from '../stats/weekly'
import { BADGE_PATH, CLASS_META } from '../components/classMeta'
import { BOARD_THEMES } from '../theme/boards'

/**
 * "My week in chess" as a 1080×1350 PNG (4:5, which X, Instagram, Reddit and Discord all
 * show uncropped), drawn on a canvas so nothing leaves the browser. It carries no usernames:
 * not yours, not your opponents'.
 */
export const CARD_W = 1080
export const CARD_H = 1350

const BG = '#1b1916'
const INK = '#f3ead8'
const MUTED = '#a39b8c'
const FAINT = '#6f685c'
const WIN = '#72a742'
const DRAW = '#a8a29e'
const LOSS = '#e0605b'
const SERIF = '"Source Serif 4 Variable", Georgia, serif'
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
const PAD = 80

export interface CardStat {
  label: string
  value: string
  sub?: { text: string; tone: 'up' | 'down' | 'plain' }
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)}`

/** Up to four headline numbers, in order of interest, skipping what this week doesn't have. */
export function cardStats(r: WeekReport): CardStat[] {
  const out: CardStat[] = [
    {
      label: r.games === 1 ? 'Game played' : 'Games played',
      value: String(r.games),
      sub: { text: `${r.wdl.win} won · ${r.wdl.draw} drawn · ${r.wdl.loss} lost`, tone: 'plain' },
    },
  ]
  if (r.accuracy !== null) {
    const d = r.prev.accuracy === null ? null : Math.round(r.accuracy - r.prev.accuracy)
    out.push({
      label: 'Accuracy',
      value: `${Math.round(r.accuracy)}%`,
      sub: d === null ? undefined : d === 0 ? { text: 'same as last week', tone: 'plain' } : { text: `${signed(d)} vs last week`, tone: d > 0 ? 'up' : 'down' },
    })
  }
  if (r.rating) {
    const d = r.rating.to - r.rating.from
    out.push({
      label: `${r.rating.timeClass[0].toUpperCase()}${r.rating.timeClass.slice(1)} rating`,
      value: String(r.rating.to),
      sub: { text: `${signed(d)} this week`, tone: d > 0 ? 'up' : d < 0 ? 'down' : 'plain' },
    })
  }
  if (r.puzzlesSolved > 0) out.push({ label: 'Puzzles solved', value: String(r.puzzlesSolved) })
  if (r.mistakesByPhase) {
    out.push({
      label: 'Most mistakes in the',
      value: r.mistakesByPhase.phase,
      sub: { text: `${r.mistakesByPhase.count} ${r.mistakesByPhase.count === 1 ? 'mistake' : 'mistakes'}`, tone: 'plain' },
    })
  }
  if (out.length < 4 && r.score !== null) out.push({ label: 'Score', value: `${Math.round(r.score)}%` })
  return out.slice(0, 4)
}

/** "Dec 15 – 21, 2026", or "Dec 29 – Jan 4, 2027" across months. */
export function weekRange(r: WeekReport): string {
  const a = new Date(r.start)
  const b = new Date(r.end - 1)
  const md = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const sameMonth = a.getMonth() === b.getMonth()
  return `${md(a)} – ${sameMonth ? b.getDate() : md(b)}, ${b.getFullYear()}`
}

/** Moves of the week are shown from the mover's side. */
const moveLabel = (ply: number, san: string) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}`

/** A piece SVG as an image the canvas can draw. Firefox draws an SVG with no width/height at size 0, so give it one. */
async function pieceImage(url: string): Promise<HTMLImageElement> {
  let svg = await (await fetch(url)).text()
  if (!/<svg[^>]*\swidth=/.test(svg)) svg = svg.replace('<svg', '<svg width="128" height="128"')
  const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = blobUrl
    await img.decode()
    return img
  } finally {
    // decode() has finished with the URL once it resolves.
    setTimeout(() => URL.revokeObjectURL(blobUrl), 0)
  }
}

function drawBadge(ctx: CanvasRenderingContext2D, cls: keyof typeof CLASS_META, x: number, y: number, size: number) {
  const m = CLASS_META[cls]
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size / 24, size / 24)
  ctx.fillStyle = m.color
  ctx.fill(new Path2D(BADGE_PATH))
  for (const p of m.glyph) {
    const path = new Path2D(p.d)
    if (p.fill) {
      ctx.fillStyle = '#fff'
      ctx.fill(path)
    } else {
      ctx.strokeStyle = p.cut ? m.color : '#fff'
      ctx.lineWidth = p.stroke ?? 2.5
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke(path)
    }
  }
  ctx.restore()
}

async function drawBoard(
  ctx: CanvasRenderingContext2D,
  move: NonNullable<WeekReport['bestMove']>,
  x: number,
  y: number,
  size: number,
  look: { boardTheme: string; pieceSet: string },
) {
  const theme = BOARD_THEMES.find((t) => t.id === look.boardTheme) ?? BOARD_THEMES[0]
  const sq = size / 8
  const flip = move.fenBefore.split(' ')[1] === 'b'
  const at = (s: string) => {
    const f = 'abcdefgh'.indexOf(s[0])
    const r = Number(s[1]) - 1
    return flip ? { c: 7 - f, row: r } : { c: f, row: 7 - r }
  }
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, 10)
  ctx.clip()
  for (let row = 0; row < 8; row++) {
    for (let c = 0; c < 8; c++) {
      ctx.fillStyle = (row + c) % 2 ? theme.dark : theme.light
      ctx.fillRect(x + c * sq, y + row * sq, sq, sq)
    }
  }
  // The squares the move left and reached, tinted with its class colour.
  const color = CLASS_META[move.cls].color
  ctx.globalAlpha = 0.5
  ctx.fillStyle = color
  for (const s of [move.uci.slice(0, 2), move.uci.slice(2, 4)]) {
    const p = at(s)
    ctx.fillRect(x + p.c * sq, y + p.row * sq, sq, sq)
  }
  ctx.globalAlpha = 1

  const rows = move.fenBefore.split(' ')[0].split('/')
  const pieces: { piece: string; c: number; row: number }[] = []
  rows.forEach((line, r) => {
    let f = 0
    for (const ch of line) {
      if (/\d/.test(ch)) f += Number(ch)
      else {
        pieces.push({ piece: ch, c: flip ? 7 - f : f, row: flip ? 7 - r : r })
        f++
      }
    }
  })
  const urls = [...new Set(pieces.map((p) => p.piece))]
  const imgs = new Map(
    await Promise.all(
      urls.map(async (p) => [p, await pieceImage(`/pieces/${look.pieceSet}/${p === p.toUpperCase() ? 'w' : 'b'}${p.toUpperCase()}.svg`)] as const),
    ),
  )
  for (const p of pieces) ctx.drawImage(imgs.get(p.piece)!, x + p.c * sq, y + p.row * sq, sq, sq)

  // The move as an arrow in its class colour.
  const from = at(move.uci.slice(0, 2))
  const to = at(move.uci.slice(2, 4))
  const x1 = x + (from.c + 0.5) * sq
  const y1 = y + (from.row + 0.5) * sq
  const x2 = x + (to.c + 0.5) * sq
  const y2 = y + (to.row + 0.5) * sq
  const len = Math.hypot(x2 - x1, y2 - y1)
  const ux = (x2 - x1) / len
  const uy = (y2 - y1) / len
  const head = sq * 0.42
  const ex = x2 - ux * head
  const ey = y2 - uy * head
  ctx.globalAlpha = 0.85
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = sq * 0.2
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(ex, ey)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(ex - uy * head * 0.75, ey + ux * head * 0.75)
  ctx.lineTo(ex + uy * head * 0.75, ey - ux * head * 0.75)
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.restore()

  // The class badge on the destination square's corner, as on the review board.
  drawBadge(ctx, move.cls, x + (to.c + 1) * sq - sq * 0.42, y + to.row * sq - sq * 0.12, sq * 0.54)
}

/** Draw the card. `look` is the board and piece set from Settings. */
export async function drawWeekCard(r: WeekReport, look: { boardTheme: string; pieceSet: string }): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`600 80px ${SERIF}`), document.fonts.load(`500 28px ${SERIF}`)]).catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  ctx.textBaseline = 'alphabetic'

  // Header: logo and name, the week on the right.
  const logo = await pieceImage('/favicon.svg')
  ctx.drawImage(logo, PAD, 72, 60, 60)
  ctx.fillStyle = INK
  ctx.font = `600 40px ${SERIF}`
  ctx.fillText('Eloholic', PAD + 78, 116)
  ctx.fillStyle = MUTED
  ctx.font = `500 28px ${SANS}`
  ctx.textAlign = 'right'
  ctx.fillText(weekRange(r), CARD_W - PAD, 114)
  ctx.textAlign = 'left'

  ctx.fillStyle = INK
  ctx.font = `600 84px ${SERIF}`
  ctx.fillText('My week in chess', PAD, 262)

  // Up to four numbers in a 2×2 grid.
  const stats = cardStats(r)
  const colW = (CARD_W - PAD * 2) / 2
  stats.forEach((s, i) => {
    const x = PAD + (i % 2) * colW
    const y = 330 + Math.floor(i / 2) * 200
    ctx.fillStyle = MUTED
    ctx.font = `500 28px ${SANS}`
    ctx.fillText(s.label, x, y + 28)
    ctx.fillStyle = INK
    ctx.font = `600 96px ${SERIF}`
    let value = s.value[0].toUpperCase() + s.value.slice(1)
    while (ctx.measureText(value).width > colW - 24 && value.length > 2) value = value.slice(0, -2) + '…'
    ctx.fillText(value, x, y + 122)
    if (s.sub) {
      ctx.fillStyle = s.sub.tone === 'up' ? WIN : s.sub.tone === 'down' ? LOSS : MUTED
      ctx.font = `${s.sub.tone === 'plain' ? 500 : 600} 28px ${SANS}`
      ctx.fillText(s.sub.text, x, y + 166)
    }
  })

  const top = 330 + Math.ceil(stats.length / 2) * 200 + 30
  if (r.bestMove) {
    const size = Math.min(440, CARD_H - 150 - top)
    await drawBoard(ctx, r.bestMove, PAD, top, size, look)
    const tx = PAD + size + 56
    const m = CLASS_META[r.bestMove.cls]
    ctx.fillStyle = MUTED
    ctx.font = `500 28px ${SANS}`
    ctx.fillText('Move of the week', tx, top + 60)
    drawBadge(ctx, r.bestMove.cls, tx, top + 92, 56)
    ctx.fillStyle = INK
    ctx.font = `600 64px ${SERIF}`
    ctx.fillText(moveLabel(r.bestMove.ply, r.bestMove.san), tx + 72, top + 142)
    ctx.fillStyle = m.color
    ctx.font = `600 32px ${SANS}`
    ctx.fillText(m.label, tx, top + 200)
  } else {
    // No highlight this week: the results as one bar.
    const total = r.wdl.win + r.wdl.draw + r.wdl.loss
    const w = CARD_W - PAD * 2
    ctx.fillStyle = MUTED
    ctx.font = `500 28px ${SANS}`
    ctx.fillText('Results', PAD, top + 40)
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(PAD, top + 64, w, 40, 8)
    ctx.clip()
    let x = PAD
    for (const [n, c] of [
      [r.wdl.win, WIN],
      [r.wdl.draw, DRAW],
      [r.wdl.loss, LOSS],
    ] as const) {
      const segment = total ? (n / total) * w : 0
      ctx.fillStyle = c
      ctx.fillRect(x, top + 64, segment, 40)
      x += segment
    }
    ctx.restore()
  }

  ctx.fillStyle = FAINT
  ctx.font = `500 28px ${SANS}`
  ctx.fillText('Free game review at eloholic.pages.dev', PAD, CARD_H - 72)
  return canvas
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the card'))), 'image/png'))
}
