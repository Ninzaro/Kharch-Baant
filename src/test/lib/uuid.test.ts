import { describe, it, expect, vi, afterEach } from 'vitest'
import { webcrypto } from 'node:crypto'
import { randomId } from '../../../lib/uuid'

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

afterEach(() => { vi.unstubAllGlobals() })

describe('randomId', () => {
  it('uses crypto.randomUUID when the browser has it', () => {
    const randomUUID = vi.fn(() => '11111111-1111-4111-8111-111111111111')
    vi.stubGlobal('crypto', { randomUUID, getRandomValues: vi.fn() })
    expect(randomId()).toBe('11111111-1111-4111-8111-111111111111')
    expect(randomUUID).toHaveBeenCalledOnce()
  })

  it('builds a v4 UUID from getRandomValues on older browsers', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => { arr.fill(0xff); return arr },
    })
    expect(randomId()).toMatch(V4)
  })

  it('gives different ids each call on the fallback path', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => webcrypto.getRandomValues(arr),
    })
    expect(randomId()).not.toBe(randomId())
  })
})
