const HOME_TITLE = 'Eloholic: free chess game review'

/**
 * Pages besides Home that are worth finding in a search: they work for anyone, with no games imported.
 * The build gives each its own HTML file and lists it in the sitemap. Every other address gets the
 * home page's HTML, which names Home as the page to list.
 */
export const SEARCH_PAGES = [
  {
    path: '/analysis',
    title: 'Free chess analysis board with Stockfish | Eloholic',
    description: 'Play moves for either side and see each one graded, from brilliant to blunder. Stockfish runs in your browser: free, no account, no daily limit.',
  },
  {
    path: '/puzzles',
    title: 'Free chess puzzles, and ones from your own games | Eloholic',
    description: 'Solve rated chess puzzles and a new daily puzzle, or practise the mistakes from your own chess.com and lichess games. Free, no account, no daily limit.',
  },
]

/** What the browser tab says on a page. */
export const titleOf = (path: string) => SEARCH_PAGES.find((p) => p.path === path)?.title ?? HOME_TITLE

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

/** The home page's HTML with a page's own title, description and address. */
export function searchPageHtml(home: string, site: string, { path, title, description }: (typeof SEARCH_PAGES)[number]) {
  const swap = (html: string, tag: RegExp, value: string) => {
    if (!tag.test(html)) throw new Error(`index.html has no ${tag}`)
    return html.replace(tag, (_, before: string, after: string) => before + escape(value) + after)
  }
  let html = swap(home, /(<title>)[^<]*(<\/title>)/, title)
  html = swap(html, /(<link rel="canonical" href=")[^"]*(")/, site + path)
  html = swap(html, /(<meta property="og:url" content=")[^"]*(")/, site + path)
  html = swap(html, /(<meta property="og:title" content=")[^"]*(")/, title)
  html = swap(html, /(<meta name="description" content=")[^"]*(")/, description)
  return swap(html, /(<meta property="og:description" content=")[^"]*(")/, description)
}

export const sitemap = (site: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${['/', ...SEARCH_PAGES.map((p) => p.path)].map((path) => `  <url><loc>${site}${path}</loc></url>`).join('\n')}
</urlset>
`
