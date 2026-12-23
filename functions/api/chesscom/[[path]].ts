// Cloudflare Pages Function: same-origin proxy for chess.com's public game archives, player profiles and stats.
const ALLOWED = /^player\/[A-Za-z0-9_-]{1,40}(\/stats|\/games\/(archives|\d{4}\/\d{2}(\/pgn)?))?$/

export const onRequestGet = async ({ params }: { params: { path?: string[] } }) => {
  const path = (params.path ?? []).join('/')
  if (!ALLOWED.test(path)) return new Response('Not allowed', { status: 400 })
  const upstream = await fetch(`https://api.chess.com/pub/${path}`, {
    headers: { 'User-Agent': 'Eloholic chess analysis (open-source, self-hosted)' },
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { 'Content-Type': path.endsWith('/pgn') ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'public, max-age=300' },
  })
}
