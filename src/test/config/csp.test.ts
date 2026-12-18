import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { readdirSync } from 'node:fs'

// The security header allows the two inline scripts by their SHA-256 hash.
// If a script changes, its hash in vercel.json must change too, or the
// browser will block it, since the header is enforced.

const root = process.cwd()

function inlineScriptHashes(file: string): string[] {
  const html = readFileSync(resolve(root, file), 'utf8')
  const out: string[] = []
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    if ((m[1] || '').includes('src=')) continue
    out.push(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`)
  }
  return out
}

describe('Content-Security-Policy', () => {
  const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'))
  const all = vercel.headers.flatMap((h: { headers: { key: string; value: string }[] }) => h.headers)
  const csp: string = all.find((h: { key: string }) => /^Content-Security-Policy/.test(h.key))?.value ?? ''

  it('is set and enforced', () => {
    expect(csp).toContain("default-src 'self'")
    expect(all.some((h: { key: string }) => h.key === 'Content-Security-Policy')).toBe(true)
    expect(all.some((h: { key: string }) => h.key === 'Content-Security-Policy-Report-Only')).toBe(false)
  })

  const pages = ['index.html', ...readdirSync(resolve(root, 'public')).filter((f) => f.endsWith('.html')).map((f) => `public/${f}`)]

  it.each(pages)('allows the inline scripts in %s', (file) => {
    for (const hash of inlineScriptHashes(file)) expect(csp).toContain(hash)
  })
})
