/** A score from the point of view of the side to move. */
export interface Score {
  cp?: number
  mate?: number
}

export interface EngineLine {
  multipv: number
  depth: number
  score: Score
  pv: string[]
}

export interface PositionEval {
  /** Best lines, best first. Scores are from White's point of view. */
  lines: { move: string; pv: string[]; cp?: number; mate?: number }[]
  depth: number
  /** `cloud` (lichess's opening scores) and `tablebase` are only in reviews saved up to 2026-12-24. */
  source: 'engine' | 'cloud' | 'tablebase' | 'terminal'
}

export type EngineFlavor = 'lite' | 'lite-single' | 'full' | 'full-single'
