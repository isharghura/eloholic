import type { MoveClass } from '../analysis/types'

/**
 * Our own review of SAMPLE_PGN (depth 16), recorded so the welcome page can show one
 * before an engine has loaded. Re-record it if the labels change.
 */
export const SAMPLE_REVIEW: { san: string; cls: MoveClass; eval: { cp?: number; mate?: number } }[] = [
  { san: 'e4', cls: 'book', eval: { cp: 17 } },
  { san: 'e5', cls: 'book', eval: { cp: 22 } },
  { san: 'Nf3', cls: 'book', eval: { cp: 33 } },
  { san: 'd6', cls: 'book', eval: { cp: 47 } },
  { san: 'd4', cls: 'book', eval: { cp: 53 } },
  { san: 'Bg4', cls: 'book', eval: { cp: 107 } },
  { san: 'dxe5', cls: 'book', eval: { cp: 99 } },
  { san: 'Bxf3', cls: 'excellent', eval: { cp: 132 } },
  { san: 'Qxf3', cls: 'best', eval: { cp: 182 } },
  { san: 'dxe5', cls: 'best', eval: { cp: 176 } },
  { san: 'Bc4', cls: 'good', eval: { cp: 130 } },
  { san: 'Nf6', cls: 'inaccuracy', eval: { cp: 247 } },
  { san: 'Qb3', cls: 'great', eval: { cp: 261 } },
  { san: 'Qe7', cls: 'good', eval: { cp: 313 } },
  { san: 'Nc3', cls: 'inaccuracy', eval: { cp: 221 } },
  { san: 'c6', cls: 'best', eval: { cp: 214 } },
  { san: 'Bg5', cls: 'best', eval: { cp: 275 } },
  { san: 'b5', cls: 'inaccuracy', eval: { cp: 424 } },
  { san: 'Nxb5', cls: 'brilliant', eval: { cp: 422 } },
  { san: 'cxb5', cls: 'inaccuracy', eval: { cp: 615 } },
  { san: 'Bxb5+', cls: 'best', eval: { cp: 722 } },
  { san: 'Nbd7', cls: 'best', eval: { cp: 687 } },
  { san: 'O-O-O', cls: 'best', eval: { cp: 718 } },
  { san: 'Rd8', cls: 'best', eval: { cp: 732 } },
  { san: 'Rxd7', cls: 'brilliant', eval: { cp: 703 } },
  { san: 'Rxd7', cls: 'excellent', eval: { cp: 767 } },
  { san: 'Rd1', cls: 'best', eval: { cp: 798 } },
  { san: 'Qe6', cls: 'excellent', eval: { cp: 1158 } },
  { san: 'Bxd7+', cls: 'best', eval: { cp: 1091 } },
  { san: 'Nxd7', cls: 'mistake', eval: { mate: 2 } },
  { san: 'Qb8+', cls: 'brilliant', eval: { mate: 1 } },
  { san: 'Nxb8', cls: 'forced', eval: { mate: 1 } },
  { san: 'Rd8#', cls: 'best', eval: { mate: 0.5 } },
]
