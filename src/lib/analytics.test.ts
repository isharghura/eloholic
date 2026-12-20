import { describe, expect, it } from 'vitest'
import type { CaptureResult } from 'posthog-js'
import { beforeSend, scrubPath, scrubUrl } from './analytics'

const O = 'https://eloholic.pages.dev'

describe('analytics URL scrubbing', () => {
  it('drops game ids and player names from extension links', () => {
    expect(scrubPath('/open/chesscom/123456?players=alice,bob')).toBe('/open/chesscom/:id')
  })
  it('hides game ids, queries and hashes', () => {
    expect(scrubPath('/review/friend%3Achesscom%3Abob%3A123?ply=4')).toBe('/review/:id')
    expect(scrubPath('/s')).toBe('/s')
    expect(scrubUrl(`${O}/s#eyJnYW1lIjo`, O)).toBe(`${O}/s`)
    expect(scrubUrl(`${O}/review/chesscom:1?ply=3`, O)).toBe(`${O}/review/:id`)
    expect(scrubUrl(`${O}/stats`, O)).toBe(`${O}/stats`)
  })

  it('keeps only the origin of other sites', () => {
    expect(scrubUrl('https://www.reddit.com/r/chess/comments/abc/some_post/', O)).toBe('https://www.reddit.com')
    expect(scrubUrl('$direct', O)).toBe('$direct')
  })

  it('scrubs every url-like property of an event', () => {
    const e = {
      uuid: 'x',
      event: '$pageview',
      properties: { $current_url: `${O}/review/chesscom:1#x`, $pathname: '/review/chesscom:1', $referrer: '$direct', $host: 'eloholic.pages.dev', games: 3 },
      $set_once: { $initial_current_url: `${O}/s#secret` },
    } as unknown as CaptureResult
    const out = beforeSend(e, O)!
    expect(out.properties).toMatchObject({ $current_url: `${O}/review/:id`, $pathname: '/review/:id', $referrer: '$direct', $host: 'eloholic.pages.dev', games: 3 })
    expect(out.$set_once).toEqual({ $initial_current_url: `${O}/s` })
  })
})
