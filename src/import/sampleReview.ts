import type { MoveClass } from '../analysis/types'

/**
 * Our own review of SAMPLE_PGN (depth 16), recorded so the welcome page can show one
 * before an engine has loaded. Re-record it if the labels or the coach's notes change.
 */
export const SAMPLE_REVIEW: { san: string; cls: MoveClass; note: string; eval: { cp?: number; mate?: number } }[] = [
  { san: 'e4', cls: 'book', note: "Opening theory: King's Pawn Game.", eval: { cp: 17 } },
  { san: 'e5', cls: 'book', note: "Opening theory: King's Pawn Game.", eval: { cp: 22 } },
  { san: 'Nf3', cls: 'book', note: "Opening theory: King's Knight Opening.", eval: { cp: 33 } },
  { san: 'd6', cls: 'book', note: "Opening theory: Philidor Defense.", eval: { cp: 47 } },
  { san: 'd4', cls: 'book', note: "Opening theory: Philidor Defense.", eval: { cp: 53 } },
  { san: 'Bg4', cls: 'book', note: "Bg4 is a book move.", eval: { cp: 105 } },
  { san: 'dxe5', cls: 'book', note: "dxe5 is a book move.", eval: { cp: 83 } },
  { san: 'Bxf3', cls: 'good', note: "Bxf3 is a good move. Best was Nc6.", eval: { cp: 136 } },
  { san: 'Qxf3', cls: 'best', note: "Qxf3 is the best move.", eval: { cp: 135 } },
  { san: 'dxe5', cls: 'best', note: "dxe5 is the best move.", eval: { cp: 175 } },
  { san: 'Bc4', cls: 'good', note: "Bc4 is a good move. Best was Qb3.", eval: { cp: 139 } },
  { san: 'Nf6', cls: 'inaccuracy', note: "Nf6 is an inaccuracy. Best was Qf6.", eval: { cp: 244 } },
  { san: 'Qb3', cls: 'great', note: "Qb3! The only good move here.", eval: { cp: 302 } },
  { san: 'Qe7', cls: 'best', note: "Qe7 is the best move.", eval: { cp: 301 } },
  { san: 'Nc3', cls: 'good', note: "Nc3 is a good move. Best was Qxb7.", eval: { cp: 234 } },
  { san: 'c6', cls: 'best', note: "c6 is the best move.", eval: { cp: 214 } },
  { san: 'Bg5', cls: 'best', note: "Bg5 is the best move.", eval: { cp: 231 } },
  { san: 'b5', cls: 'mistake', note: "b5 is a mistake. Best was Qc7.", eval: { cp: 423 } },
  { san: 'Nxb5', cls: 'brilliant', note: "Nxb5!! A brilliant sacrifice.", eval: { cp: 434 } },
  { san: 'cxb5', cls: 'inaccuracy', note: "cxb5 is an inaccuracy. Best was Qb4+.", eval: { cp: 663 } },
  { san: 'Bxb5+', cls: 'best', note: "Bxb5+ is the best move.", eval: { cp: 717 } },
  { san: 'Nbd7', cls: 'best', note: "Nbd7 is the best move.", eval: { cp: 707 } },
  { san: 'O-O-O', cls: 'great', note: "O-O-O! The only good move here.", eval: { cp: 703 } },
  { san: 'Rd8', cls: 'best', note: "Rd8 is the best move.", eval: { cp: 676 } },
  { san: 'Rxd7', cls: 'brilliant', note: "Rxd7!! A brilliant sacrifice.", eval: { cp: 742 } },
  { san: 'Rxd7', cls: 'excellent', note: "Rxd7 is excellent.", eval: { cp: 780 } },
  { san: 'Rd1', cls: 'great', note: "Rd1! The only good move here.", eval: { cp: 787 } },
  { san: 'Qe6', cls: 'excellent', note: "Qe6 is excellent.", eval: { cp: 1164 } },
  { san: 'Bxd7+', cls: 'best', note: "Bxd7+ is the best move.", eval: { cp: 1093 } },
  { san: 'Nxd7', cls: 'mistake', note: "Nxd7 allows mate in 2. Best was Qxd7.", eval: { mate: 2 } },
  { san: 'Qb8+', cls: 'brilliant', note: "Qb8+!! A brilliant sacrifice that forces mate.", eval: { mate: 1 } },
  { san: 'Nxb8', cls: 'forced', note: "Nxb8 was the only legal move.", eval: { mate: 1 } },
  { san: 'Rd8#', cls: 'best', note: "Rd8# is best: mate in 1.", eval: { mate: 0.5 } },
]
