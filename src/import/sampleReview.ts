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
  { san: 'Bg4', cls: 'book', eval: { cp: 105 } },
  { san: 'dxe5', cls: 'book', eval: { cp: 83 } },
  { san: 'Bxf3', cls: 'good', eval: { cp: 136 } },
  { san: 'Qxf3', cls: 'best', eval: { cp: 135 } },
  { san: 'dxe5', cls: 'best', eval: { cp: 175 } },
  { san: 'Bc4', cls: 'good', eval: { cp: 139 } },
  { san: 'Nf6', cls: 'inaccuracy', eval: { cp: 244 } },
  { san: 'Qb3', cls: 'great', eval: { cp: 302 } },
  { san: 'Qe7', cls: 'best', eval: { cp: 301 } },
  { san: 'Nc3', cls: 'good', eval: { cp: 234 } },
  { san: 'c6', cls: 'best', eval: { cp: 214 } },
  { san: 'Bg5', cls: 'best', eval: { cp: 231 } },
  { san: 'b5', cls: 'mistake', eval: { cp: 423 } },
  { san: 'Nxb5', cls: 'brilliant', eval: { cp: 434 } },
  { san: 'cxb5', cls: 'inaccuracy', eval: { cp: 663 } },
  { san: 'Bxb5+', cls: 'best', eval: { cp: 717 } },
  { san: 'Nbd7', cls: 'best', eval: { cp: 707 } },
  { san: 'O-O-O', cls: 'best', eval: { cp: 703 } },
  { san: 'Rd8', cls: 'best', eval: { cp: 676 } },
  { san: 'Rxd7', cls: 'brilliant', eval: { cp: 742 } },
  { san: 'Rxd7', cls: 'excellent', eval: { cp: 780 } },
  { san: 'Rd1', cls: 'best', eval: { cp: 787 } },
  { san: 'Qe6', cls: 'excellent', eval: { cp: 1164 } },
  { san: 'Bxd7+', cls: 'best', eval: { cp: 1093 } },
  { san: 'Nxd7', cls: 'mistake', eval: { mate: 2 } },
  { san: 'Qb8+', cls: 'brilliant', eval: { mate: 1 } },
  { san: 'Nxb8', cls: 'forced', eval: { mate: 1 } },
  { san: 'Rd8#', cls: 'best', eval: { mate: 0.5 } },
]
