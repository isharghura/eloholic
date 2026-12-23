# Credits

Eloholic is licensed under the GNU AGPL v3 or later (see `LICENSE`). It builds on these projects and assets:

## Code

| Component | Author | License |
| --- | --- | --- |
| [Stockfish](https://github.com/official-stockfish/Stockfish) via [Stockfish.js](https://github.com/nmrugg/stockfish.js) | The Stockfish developers; Nathan Rugg / Chess.com | GPLv3 |
| [Chessground](https://github.com/lichess-org/chessground) | lichess.org | GPLv3 |
| [chess.js](https://github.com/jhlywa/chess.js) | Jeff Hlywa | BSD-2-Clause |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Microsoft | MIT |
| React, React Router, Dexie, Zustand, Recharts, Tailwind CSS | their authors | MIT / Apache-2.0 |
| [Lucide](https://lucide.dev) icons | Lucide contributors | ISC |
| [Source Serif 4](https://github.com/adobe-fonts/source-serif) font, via [Fontsource](https://fontsource.org) | Adobe (Frank Grießhammer) | SIL OFL 1.1 |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [ws](https://github.com/websockets/ws), [Zod](https://github.com/colinhacks/zod) (coach bridge) | their authors | MIT |

Win-probability and accuracy formulas follow [lichess](https://github.com/lichess-org/lila) (AGPLv3).

## Data

| Data | Source | License |
| --- | --- | --- |
| Opening names (`data/openings/*.tsv`) | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | CC0 |
| Book positions (`data/openings/master-book.txt`), counted from [over-the-board games](https://huggingface.co/datasets/Lichess/tournament-chess-games) | [lichess broadcasts](https://lichess.org/broadcast) | CC BY-SA 4.0 |
| Opening puzzles (fetched live, one at a time) | [lichess puzzle database](https://database.lichess.org/#puzzles) | Public domain (CC0) |
| Cloud evaluations, endgame tablebase | lichess.org APIs | n/a |
| Maia-3 human-move models (downloaded at runtime) | [CSSLab, University of Toronto](https://github.com/CSSLab) ([paper](https://openreview.net/forum?id=2ltBRzEHyd)); ONNX export by [bqrio](https://huggingface.co/bqrio/maia3-onnx) | AGPL-3.0 |
| Maia-3 move-vocabulary layout (checked against) | [maia-platform-frontend](https://github.com/CSSLab/maia-platform-frontend) | GPL-3.0 |

## Piece sets (`public/pieces`, from [lila](https://github.com/lichess-org/lila/blob/master/COPYING.md))

| Set | Author | License |
| --- | --- | --- |
| cburnett | Colin M.L. Burnett | GPLv2+ |
| merida | Armando Hernandez Marroquin | GPLv2+ |
| mpchess | Maxime Chupin | GPLv3+ |
| chessnut | Alexis Luengas | Apache 2.0 |
| fantasy, spatial, celtic | Maurizio Monge | MIT |
| pirouetti | pirouetti | AGPLv3+ |
| letter | usolando | AGPLv3+ |
| pixel | therealqtpi | AGPLv3+ |
| shapes | flugsio | CC BY-SA 4.0 |
| rhosgfx | RhosGFX | CC0 1.0 |

Piece sets that lila lists under non-commercial or "freeware" terms are deliberately not included.

## Sounds (`public/sounds`)

Eloholic's own: synthesized from scratch by [`scripts/sounds/generate.py`](scripts/sounds/generate.py), with no samples or recordings, and covered by this repository's license. Wooden knocks for moves, captures and castling; short marimba notes for check, promotion, game start and game end; a wooden clock tick for low time. Run `python3 scripts/sounds/generate.py` (needs ffmpeg with libmp3lame) to rebuild them.
