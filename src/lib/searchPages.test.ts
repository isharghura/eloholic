import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SITE } from './site'
import { SEARCH_PAGES, searchPageHtml, sitemap, titleOf } from './searchPages'

const home = readFileSync('index.html', 'utf8')

describe('pages for search engines', () => {
  it('names Home as the page to list, with the title the app gives it', () => {
    expect(home).toContain(`<link rel="canonical" href="${SITE}/" />`)
    expect(home).toContain(`<title>${titleOf('/')}</title>`)
  })

  it.each(SEARCH_PAGES)('gives $path its own title, description and address', (page) => {
    const html = searchPageHtml(home, SITE, page)
    expect(html).toContain(`<title>${page.title}</title>`)
    expect(html).toContain(`<meta name="description" content="${page.description}" />`)
    expect(html).toContain(`<link rel="canonical" href="${SITE}${page.path}" />`)
    expect(html).not.toContain(titleOf('/'))
    expect(html).toContain('/src/main.tsx')
  })

  it('lists them in the sitemap robots.txt points to', () => {
    expect(sitemap(SITE).match(/<loc>/g)).toHaveLength(SEARCH_PAGES.length + 1)
    expect(readFileSync('public/robots.txt', 'utf8')).toContain(`Sitemap: ${SITE}/sitemap.xml`)
  })
})
