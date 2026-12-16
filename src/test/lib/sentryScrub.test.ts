import { describe, it, expect } from 'vitest'
import { scrubUrl, scrubDeep } from '../../../lib/sentryScrub'

describe('scrubUrl', () => {
  it('hides invite tokens in full addresses and paths', () => {
    expect(scrubUrl('https://www.motamaati.in/invite/abc123XYZ?web=1')).toBe('https://www.motamaati.in/invite/:token?web=1')
    expect(scrubUrl('/invite/abc123XYZ')).toBe('/invite/:token')
    expect(scrubUrl('Navigated from /groups to /invite/s3cr3t')).toBe('Navigated from /groups to /invite/:token')
  })

  it('hides invite tokens inside an encoded fallback address', () => {
    const intent = 'intent://www.motamaati.in/invite/Zq9#Intent;S.browser_fallback_url=https%3A%2F%2Fwww.motamaati.in%2Finvite%2FZq9%3Fweb%3D1;end'
    expect(scrubUrl(intent)).not.toContain('Zq9')
  })

  it('drops the query and hash of sign-in callbacks', () => {
    expect(scrubUrl('https://www.motamaati.in/sso-callback?__clerk_status=verified&code=xyz#frag'))
      .toBe('https://www.motamaati.in/sso-callback')
    expect(scrubUrl('/native-sso?rotating_token_nonce=abc')).toBe('/native-sso')
  })

  it('leaves ordinary addresses alone', () => {
    expect(scrubUrl('https://www.motamaati.in/groups/123?tab=balances')).toBe('https://www.motamaati.in/groups/123?tab=balances')
  })
})

describe('scrubDeep', () => {
  it('scrubs every string in an event', () => {
    const event = {
      request: { url: 'https://www.motamaati.in/invite/abc' },
      transaction: '/invite/abc',
      breadcrumbs: [{ data: { from: '/', to: '/sso-callback?code=1' } }],
      count: 3,
    }
    const out = scrubDeep(event)
    expect(out.request.url).toBe('https://www.motamaati.in/invite/:token')
    expect(out.transaction).toBe('/invite/:token')
    expect(out.breadcrumbs[0].data.to).toBe('/sso-callback')
    expect(out.count).toBe(3)
    expect(event.request.url).toContain('abc')
  })
})
