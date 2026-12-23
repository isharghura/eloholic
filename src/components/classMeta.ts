import type { MoveClass } from '../analysis/types'

/**
 * One stroke or fill of a class glyph, drawn on a 24×24 grid in white on top of
 * the class colour. `cut` strokes use the badge colour instead, to carve detail
 * into a white fill (e.g. the spine of the book).
 */
export interface GlyphPart {
  d: string
  fill?: boolean
  stroke?: number
  cut?: boolean
}

export interface ClassMeta {
  label: string
  /** Badge fill. A plain hex, since it also goes into SVG markup strings and `${color}22` tints. */
  color: string
  /** Text colour for the class: a CSS variable whose light and dark values reach 4.5:1 (see index.css). */
  ink: string
  glyph: GlyphPart[]
}

const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
/** Annotation "!" centred on x: a bar and a dot. */
const excl = (x: number, w: number): GlyphPart[] => [
  { d: `M${x} 5.2v8.2`, stroke: w },
  { d: ring(x, 18.2, w * 0.56), fill: true },
]
/** Annotation "?" centred on x, with a hook of half-width h. */
const quest = (x: number, h: number, w: number): GlyphPart[] => [
  { d: `M${x - h} 8.6a${h} ${h} 0 1 1 ${h * 1.55} ${h * 0.82}c-${h * 0.45} ${h * 0.3}-${h * 0.55} ${h * 0.55}-${h * 0.55} 1.6v.8`, stroke: w },
  { d: ring(x, 18.2, w * 0.56), fill: true },
]

/**
 * Good moves use the standard annotation marks (!!, !) and bad ones (?!, ?, ??) where
 * chess has them; Best (crown), Excellent (two ticks, one up from Good), Book, Forced
 * and Miss use our own shapes. Colours are the "Tavern" set: warm, earthy, picked to
 * sit with the stout and foam accent.
 */
export const CLASS_META: Record<MoveClass, ClassMeta> = {
  brilliant: { label: 'Brilliant', color: '#2a9486', ink: 'var(--ink-brilliant)', glyph: [...excl(8.6, 3), ...excl(15.4, 3)] },
  great: { label: 'Great', color: '#4a759a', ink: 'var(--ink-great)', glyph: excl(12, 3.4) },
  best: {
    label: 'Best',
    color: '#76a03a',
    ink: 'var(--ink-best)',
    glyph: [{ d: 'M4.4 17.6 3.6 7.4l5 4L12 4.6l3.4 6.8 5-4-.8 10.2Z', fill: true }],
  },
  excellent: {
    label: 'Excellent',
    color: '#76a03a',
    ink: 'var(--ink-excellent)',
    glyph: [
      { d: 'M2.6 12.4l3.6 3.7 6.4-8.1', stroke: 3.1 },
      { d: 'M10.9 15.2l.9.9 7.6-9.4', stroke: 3.1 },
    ],
  },
  good: { label: 'Good', color: '#7f8a57', ink: 'var(--ink-good)', glyph: [{ d: 'M6.5 12.5l3.8 3.8 7.2-8.6', stroke: 3 }] },
  book: {
    label: 'Book',
    color: '#8a6545',
    ink: 'var(--ink-book)',
    glyph: [
      { d: 'M12 7.6C10 6.1 7.1 6 4.8 6.9v10.6c2.3-.9 5.2-.8 7.2.7 2-1.5 4.9-1.6 7.2-.7V6.9C16.9 6 14 6.1 12 7.6Z', fill: true },
      { d: 'M12 8v9.6', stroke: 1.3, cut: true },
    ],
  },
  forced: {
    label: 'Forced',
    color: '#857c71',
    ink: 'var(--ink-forced)',
    glyph: [
      { d: 'M7 11h10v7.5H7Z', fill: true },
      { d: 'M9.2 11V8.6a2.8 2.8 0 0 1 5.6 0V11', stroke: 2.2 },
    ],
  },
  inaccuracy: { label: 'Inaccuracy', color: '#d39c35', ink: 'var(--ink-inaccuracy)', glyph: [...quest(8.2, 3, 2.7), ...excl(16.6, 2.9)] },
  mistake: { label: 'Mistake', color: '#c46a2c', ink: 'var(--ink-mistake)', glyph: quest(12, 3.9, 3.2) },
  miss: { label: 'Miss', color: '#c24f6c', ink: 'var(--ink-miss)', glyph: [{ d: 'M7.4 7.4l9.2 9.2M16.6 7.4l-9.2 9.2', stroke: 3.2 }] },
  blunder: { label: 'Blunder', color: '#a62f2b', ink: 'var(--ink-blunder)', glyph: [...quest(7.3, 2.7, 2.6), ...quest(16.7, 2.7, 2.6)] },
}

/** Rounded-square badge the glyphs sit on (24×24). */
export const BADGE_PATH = 'M7.5 1h9A6.5 6.5 0 0 1 23 7.5v9a6.5 6.5 0 0 1-6.5 6.5h-9A6.5 6.5 0 0 1 1 16.5v-9A6.5 6.5 0 0 1 7.5 1Z'

/** SVG markup for a class's glyph parts (no wrapper), for places that need a string. */
export function glyphMarkup(cls: MoveClass): string {
  const m = CLASS_META[cls]
  return m.glyph
    .map((p) =>
      p.fill
        ? `<path d="${p.d}" fill="#fff"/>`
        : `<path d="${p.d}" fill="none" stroke="${p.cut ? m.color : '#fff'}" stroke-width="${p.stroke ?? 2.5}" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('')
}

/** Badge drawn in the top-right corner of a square (chessground customSvg, 100×100 = one square). */
export function classBadgeSvg(cls: MoveClass): string {
  const m = CLASS_META[cls]
  return `<g transform="translate(64 -2) scale(1.5)">
    <path d="${BADGE_PATH}" fill="${m.color}" stroke="#fff" stroke-width="1.6"/>
    ${glyphMarkup(cls)}
  </g>`
}

/** The puzzle's verdict on a square: a green tick or a red cross, placed like a class badge. */
export function resultBadgeSvg(ok: boolean): string {
  return `<g transform="translate(64 -2) scale(1.5)">
    <path d="${BADGE_PATH}" fill="${ok ? '#4f7f26' : '#a62f2b'}" stroke="#fff" stroke-width="1.6"/>
    <path d="${ok ? 'M6.8 12.6l3.6 3.6 7-8' : 'M7.6 7.6l8.8 8.8M16.4 7.6l-8.8 8.8'}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`
}
