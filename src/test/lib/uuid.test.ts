import { describe, it, expect, vi, afterEach } from 'vitest'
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
    const id = randomId()
    expect(id).toMatch(V4)
  })

  it('still returns a valid id with no crypto at all', () => {
    vi.stubGlobal('crypto', undefined)
    expect(randomId()).toMatch(V4)
  })

  it('gives different ids each call on the fallback path', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint8Array) => { for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256); return arr },
    })
    expect(randomId()).not.toBe(randomId())
  })
})
