/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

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

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { headers: isolationHeaders, proxy: chesscomProxy },
  preview: { headers: isolationHeaders, proxy: chesscomProxy },
  build: { chunkSizeWarningLimit: 1000 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'coach/**/*.test.ts'],
    tags: [{ name: 'slow', description: 'Takes 20 seconds or more. `npm run test:quick` skips these.' }],
  },
})
