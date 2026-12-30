# Deploying your own copy

The multi-threaded engine needs the page to be [cross-origin isolated](https://web.dev/articles/cross-origin-isolation-guide). It falls back to single-threaded automatically when it isn't.

## Free hosting on Cloudflare Pages (recommended)

The free plan covers this app: unlimited bandwidth and requests for static files, and 100k function calls a day for the chess.com proxy.

1. Push this repo to GitHub.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages → Create → Pages → Connect to Git** and pick the repo.
3. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Node version comes from `.node-version` (24).
4. **Save and Deploy.** You get `https://<project>.pages.dev`, and every push to `main` redeploys. Pull requests get preview URLs.

To deploy from your machine instead: `npm run build && npx wrangler pages deploy` (uses `wrangler.toml`).

How the pieces fit:
- `public/_headers` sets COOP/COEP, so the page is cross-origin isolated and the multi-threaded engine works.
- `functions/api/chesscom/[[path]].ts` is the chess.com proxy.
- Unknown paths fall back to `index.html` (SPA routing). `/analysis` and `/puzzles` get HTML files of their own, with their own title for search engines (`src/lib/searchPages.ts`).
- Every file is under the 25 MiB per-file limit. The largest is the 14 MB ONNX runtime for Maia.

The live site (https://eloholic.com) is deployed this way: the headers are served, `crossOriginIsolated` is true, and the proxy returns archives.

## Vercel

`vercel.json` sets the COOP/COEP headers and SPA rewrites. `api/chesscom.ts` is the chess.com proxy.

**chess.com proxy:** the browser tries chess.com's public API directly first. If CORS blocks the request, it uses the small same-origin proxy above instead. The proxy only forwards player game-archive paths.

**Full engine:** the ~94 MB Full NNUE wasm is too large for most static hosts, so it streams from unpkg when you select it.

**lichess import:** works from the browser without a token. If you test the export (`/api/games/user/…`) with curl, set your own User-Agent: lichess answers curl's default one with a 404. If lichess ever refuses anonymous downloads, you can add a personal API token in Settings → Advanced; no scopes are needed.
