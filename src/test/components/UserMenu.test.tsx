import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  user: null as any,
  isLoaded: true,
  openUserProfile: vi.fn(),
  signOut: vi.fn<() => Promise<void>>(),
}))

vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ user: h.user, isLoaded: h.isLoaded }),
  useClerk: () => ({ openUserProfile: h.openUserProfile }),
  UserButton: () => { throw new Error('UserButton should not be used') },
}))

vi.mock('../../../contexts/SupabaseAuthContext', () => ({
  useAuth: () => ({ person: { id: 'person-1', name: 'Ninad Test' }, signOut: h.signOut }),
}))

import { UserMenu } from '../../../components/auth/UserMenu'

beforeEach(() => {
  h.user = { id: 'u1', fullName: 'Ninad Test', hasImage: false, imageUrl: '', primaryEmailAddress: { emailAddress: 'n@example.com' } }
  h.isLoaded = true
  h.openUserProfile.mockReset()
  h.signOut.mockReset().mockResolvedValue(undefined)
})

describe('UserMenu', () => {
  it('shows a plain button with the initial, without loading Clerk UI', () => {
    render(<UserMenu />)
    expect(screen.getByRole('button', { name: 'Open account menu' })).toHaveTextContent('N')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens Clerk account screens only when asked', () => {
    render(<UserMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Open account menu' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage account' }))
    expect(h.openUserProfile).toHaveBeenCalledTimes(1)
  })

  it('signs out through the app so the phone session is cleared too', async () => {
    render(<UserMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Open account menu' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => expect(h.signOut).toHaveBeenCalledTimes(1))
  })

  it('keeps account actions off while sign-in is still finishing', () => {
    h.user = null
    h.isLoaded = false
    render(<UserMenu />)
    fireEvent.click(screen.getByRole('button', { name: 'Open account menu' }))
    expect(screen.getByRole('menuitem', { name: 'Manage account' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'Sign out' })).toBeDisabled()
    expect(screen.getByText('Signing you in...')).toBeInTheDocument()
  })
})
