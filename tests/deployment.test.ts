import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('does not proxy play routes to Cloudflare’s canonical index redirect', () => {
  const redirects = existsSync('public/_redirects') ? readFileSync('public/_redirects', 'utf8') : ''
  expect(redirects).not.toMatch(/^\s*\/(?:play\/?|\*)\s+\/index(?:\.html)?(?:\s|$)/m)
})
