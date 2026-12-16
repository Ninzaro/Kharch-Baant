import { describe, it, expect, vi } from 'vitest'
import { deleteAccountInOrder } from '../../../lib/deleteAccount'

describe('deleteAccountInOrder', () => {
  it('clears the profile before deleting the sign-in', async () => {
    const calls: string[] = []
    const outcome = await deleteAccountInOrder({
      anonymizeProfile: async () => { calls.push('profile'); return { success: true } },
      deleteSignIn: async () => { calls.push('signin') },
    })
    expect(outcome).toEqual({ ok: true })
    expect(calls).toEqual(['profile', 'signin'])
  })

  it('keeps the sign-in when the profile step fails', async () => {
    const deleteSignIn = vi.fn()
    const outcome = await deleteAccountInOrder({
      anonymizeProfile: async () => ({ success: false, error: 'boom' }),
      deleteSignIn,
    })
    expect(outcome).toMatchObject({ ok: false, stage: 'profile', message: 'boom' })
    expect(deleteSignIn).not.toHaveBeenCalled()
  })

  it('keeps the sign-in when the profile step throws', async () => {
    const deleteSignIn = vi.fn()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const outcome = await deleteAccountInOrder({
      anonymizeProfile: async () => { throw new Error('network') },
      deleteSignIn,
    })
    expect(outcome).toMatchObject({ ok: false, stage: 'profile' })
    expect(deleteSignIn).not.toHaveBeenCalled()
  })

  it('asks for a retry when the sign-in delete fails after the profile was cleared', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const outcome = await deleteAccountInOrder({
      anonymizeProfile: async () => ({ success: true }),
      deleteSignIn: async () => { throw new Error('clerk down') },
    })
    expect(outcome).toMatchObject({ ok: false, stage: 'signin' })
  })
})
