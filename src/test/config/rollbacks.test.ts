import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Every migration from 16 December 2026 onwards must ship with an undo script
// of the same name in supabase/rollbacks/ (see docs/rollback-runbook.md).
const FIRST_WITH_ROLLBACK = '20261216'

const root = process.cwd()
const migrations = readdirSync(resolve(root, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql') && f.slice(0, 8) >= FIRST_WITH_ROLLBACK)
const rollbacks = new Set(readdirSync(resolve(root, 'supabase/rollbacks')))

describe('database undo scripts', () => {
  it.each(migrations)('%s has an undo script', (file) => {
    expect(rollbacks.has(file)).toBe(true)
    expect(readFileSync(resolve(root, 'supabase/rollbacks', file), 'utf8').trim()).not.toBe('')
  })
})
