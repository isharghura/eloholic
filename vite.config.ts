/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { SITE } from './src/lib/site.ts'
import { SEARCH_PAGES, searchPageHtml, sitemap } from './src/lib/searchPages.ts'

// Cross-origin isolation lets the multi-threaded Stockfish build use SharedArrayBuffer.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

// Same-origin proxy for chess.com's public API, used when a direct browser
// request is blocked. Mirrors api/chesscom.ts (Vercel) and functions/ (Cloudflare).
const chesscomProxy = {
  '/api/chesscom': {
    target: 'https://api.chess.com',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api\/chesscom/, '/pub'),
    headers: { 'User-Agent': 'Eloholic chess analysis (open-source, self-hosted)' },
  },
}

/** Writes /analysis and the like as files of their own, so search engines don't take them for copies of the home page. */
function searchPages(): Plugin {
  return {
    name: 'search-pages',
    apply: 'build',
    writeBundle({ dir }) {
      const home = readFileSync(join(dir!, 'index.html'), 'utf8')
      for (const page of SEARCH_PAGES) writeFileSync(join(dir!, `${page.path}.html`), searchPageHtml(home, SITE, page))
      writeFileSync(join(dir!, 'sitemap.xml'), sitemap(SITE))
    },
  }
}

/**
 * Tells the service worker (public/sw.js) which files to save, so the app opens without a connection:
 * all of them, except what no page needs offline, and what's only saved once it's used: files too
 * large to download for everyone, and puzzles, where each player needs the ones near their rating.
 */
function offlineFiles(): Plugin {
  // The full engines' loaders (not the lite ones) read where their 94 MB file is from the # in their
  // address, which a saved copy doesn't have. Without that file they're no use offline anyway.
  const skip = /^(_headers|sw\.js|[^/]+\.html|robots\.txt|sitemap\.xml|og\.png|(flags|icons)\/.*|engines\/stockfish-[\d.]+(-single)?\.js|(.*\/)?\..*)$/
  const large = 5_000_000
  return {
    name: 'offline-files',
    apply: 'build',
    writeBundle({ dir }) {
      const read = (path: string) => readFileSync(join(dir!, path))
      const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex').slice(0, 8)
      const files: string[] = []
      const later: string[] = []
      for (const found of readdirSync(dir!, { recursive: true, encoding: 'utf8' }).sort()) {
        const path = found.replaceAll('\\', '/')
        if (skip.test(path) || !statSync(join(dir!, path)).isFile()) continue
        const data = read(path)
        if (data.length > large || path.startsWith('puzzles/')) later.push(`/${path}`)
        // Vite puts a hash in the names in assets/; the others get one here.
        else files.push(path.startsWith('assets/') ? `/${path}` : `/${path}?${hash(data)}`)
      }
      const build = { home: `/?${hash(read('index.html'))}`, files, later }
      const sw = read('sw.js').toString()
      const filled = sw.replace(/^const BUILD = .*$/m, () => `const BUILD = ${JSON.stringify({ version: hash(JSON.stringify(build)), ...build })}`)
      if (filled === sw) this.error('sw.js has no "const BUILD" line to fill in')
      writeFileSync(join(dir!, 'sw.js'), filled)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), searchPages(), offlineFiles()],
  server: { headers: isolationHeaders, proxy: chesscomProxy },
  preview: { headers: isolationHeaders, proxy: chesscomProxy },
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    tags: [{ name: 'slow', description: 'Takes 20 seconds or more. `npm run test:quick` skips these.' }],
  },
})
