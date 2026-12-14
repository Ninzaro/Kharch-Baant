import React from 'react'
import { render, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Tests for the Clerk → Supabase Realtime auth bridge.
 *
 * The bug these tests guard against: `setRealtimeAuth` was defined inside
 * SupabaseAuthContext but never invoked. Realtime WebSocket channels therefore
 * connected with only the anon apikey, and any RLS policy that depends on
 * auth.jwt() over Realtime received zero events.
 *
 * See ARCHITECTURE.md §9 for the auth flow and §15 for the history.
 */

// --- Mocks -------------------------------------------------------------------
// vi.mock factories are hoisted above imports, so any shared spies must be
// declared with vi.hoisted to be visible at that time.
const h = vi.hoisted(() => ({
  mockGetToken: vi.fn<() => Promise<string | null>>(),
  mockSignOut: vi.fn<() => Promise<void>>(),
  mockEnsureUserExists: vi.fn(),
  setRealtimeAuthSpy: vi.fn<(token?: string | null) => Promise<void>>(),
  setClerkTokenGetterSpy: vi.fn(),
  holdTokenRequestsSpy: vi.fn(),
  releaseTokenRequestsSpy: vi.fn(),
  clearNativeClerkSessionSpy: vi.fn<() => Promise<void>>(),
  clerkState: {
    user: null as any,
    session: null as any,
    isUserLoaded: true,
    isSessionLoaded: true,
  },
}))

vi.mock('@clerk/clerk-react', () => ({
  useUser: () => ({ user: h.clerkState.user, isLoaded: h.clerkState.isUserLoaded }),
  useSession: () => ({ session: h.clerkState.session, isLoaded: h.clerkState.isSessionLoaded }),
  useClerk: () => ({ signOut: h.mockSignOut }),
}))

vi.mock('../../../lib/supabase', () => ({
  supabase: { realtime: { setAuth: vi.fn() } },
  getClerkSupabaseToken: async () => {
    const token = await h.mockGetToken()
    return token ?? ''
  },
  setRealtimeAuth: h.setRealtimeAuthSpy,
  setClerkTokenGetter: h.setClerkTokenGetterSpy,
  holdTokenRequestsUntilSignedIn: h.holdTokenRequestsSpy,
  releaseTokenRequests: h.releaseTokenRequestsSpy,
}))

vi.mock('../../../services/nativeAuthBridge', () => ({
  clearNativeClerkSession: h.clearNativeClerkSessionSpy,
}))

vi.mock('../../../services/supabaseApiService', () => ({
  ensureUserExists: (...args: any[]) => h.mockEnsureUserExists(...args),
}))

// Import AFTER mocks are registered.
import { SupabaseAuthProvider, useAuth } from '../../../contexts/SupabaseAuthContext'
import { queryClient } from '../../../lib/queryClient'
import { useAppStore } from '../../../store/appStore'

// --- Test harness ------------------------------------------------------------

const Probe: React.FC<{ onAuth?: (v: ReturnType<typeof useAuth>) => void }> = ({ onAuth }) => {
  const auth = useAuth()
  onAuth?.(auth)
  return <div data-testid="probe">{auth.person?.id ?? 'no-person'}</div>
}

const renderWithProvider = (onAuth?: (v: ReturnType<typeof useAuth>) => void) =>
  render(
    <SupabaseAuthProvider>
      <Probe onAuth={onAuth} />
    </SupabaseAuthProvider>,
  )

// --- Setup -------------------------------------------------------------------

beforeEach(() => {
  // NOTE: fake timers are opt-in per-test (see interval/unmount tests below).
  // Using them globally breaks @testing-library's waitFor, which polls via
  // setTimeout.
  h.setRealtimeAuthSpy.mockReset().mockResolvedValue(undefined)
  h.mockGetToken.mockReset().mockResolvedValue('jwt-token-v1')
  h.mockSignOut.mockReset().mockResolvedValue(undefined)
  h.setClerkTokenGetterSpy.mockReset()
  h.holdTokenRequestsSpy.mockReset()
  h.releaseTokenRequestsSpy.mockReset()
  h.clearNativeClerkSessionSpy.mockReset().mockResolvedValue(undefined)
  h.mockEnsureUserExists.mockReset().mockResolvedValue({
    id: 'person-1',
    name: 'Test User',
    avatarUrl: '',
    email: 'test@example.com',
    authUserId: 'clerk-user-1',
  })
  h.clerkState.user = null
  h.clerkState.session = null
  h.clerkState.isUserLoaded = true
  h.clerkState.isSessionLoaded = true
  queryClient.clear()
  localStorage.clear()
  useAppStore.getState().setSelectedGroupId(null)
})

afterEach(() => {
  vi.useRealTimers() // safe even if a test didn't enable fake timers
})

// --- Tests -------------------------------------------------------------------

describe('SupabaseAuthContext — Realtime auth wiring', () => {
  it('calls setRealtimeAuth with the Clerk JWT when a session loads', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }

    renderWithProvider()

    await waitFor(() => {
      expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-v1')
    })
  })

  it('primes Realtime auth BEFORE resolving the person (so bridges find an authed WS)', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }

    const callOrder: string[] = []
    h.setRealtimeAuthSpy.mockImplementation(async () => {
      callOrder.push('setRealtimeAuth')
    })
    h.mockEnsureUserExists.mockImplementation(async () => {
      callOrder.push('ensureUserExists')
      return { id: 'person-1', name: 'Test User', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' }
    })

    renderWithProvider()

    await waitFor(() => {
      expect(callOrder).toEqual(['setRealtimeAuth', 'ensureUserExists'])
    })
  })

  it('refreshes the Realtime JWT on an interval (Clerk tokens expire in ~60s)', async () => {
    // Fake timers from the start so the setInterval created during render is
    // under our control. We flush microtasks with advanceTimersByTimeAsync(0)
    // instead of waitFor (which would hang under fake timers).
    vi.useFakeTimers()

    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }

    renderWithProvider()

    // Let the async syncUser effect resolve (getToken → setRealtimeAuth → ensureUserExists).
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    expect(h.setRealtimeAuthSpy).toHaveBeenCalledTimes(1)
    expect(h.setRealtimeAuthSpy).toHaveBeenLastCalledWith('jwt-token-v1')

    // Simulate Clerk rotating the token before the interval fires.
    h.mockGetToken.mockResolvedValue('jwt-token-v2')

    await act(async () => { await vi.advanceTimersByTimeAsync(50_000) })

    expect(h.setRealtimeAuthSpy).toHaveBeenCalledTimes(2)
    expect(h.setRealtimeAuthSpy).toHaveBeenLastCalledWith('jwt-token-v2')
  })

  it('clears Realtime auth on sign-out', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }

    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((v) => { authRef = v })

    await waitFor(() => expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-v1'))

    queryClient.setQueryData(['groups', 'person-1'], [{ id: 'private-group' }])
    localStorage.setItem('pendingInviteToken', 'private-invite')
    useAppStore.getState().setSelectedGroupId('private-group')

    await act(async () => {
      await authRef!.signOut()
    })

    expect(h.setRealtimeAuthSpy).toHaveBeenLastCalledWith(null)
    expect(h.clearNativeClerkSessionSpy).toHaveBeenCalledTimes(1)
    expect(h.mockSignOut).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(localStorage.getItem('pendingInviteToken')).toBeNull()
    expect(useAppStore.getState().selectedGroupId).toBeNull()
  })

  it('clears the native session when Clerk UserButton signs out directly', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1', getToken: vi.fn() }

    const view = renderWithProvider()
    await waitFor(() => expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-v1'))

    queryClient.setQueryData(['people', 'person-1'], [{ id: 'person-1' }])
    localStorage.setItem('pendingInviteToken', 'private-invite')
    useAppStore.getState().setSelectedGroupId('private-group')

    h.clerkState.user = null
    h.clerkState.session = null
    view.rerender(
      <SupabaseAuthProvider>
        <Probe />
      </SupabaseAuthProvider>,
    )

    await waitFor(() => expect(h.clearNativeClerkSessionSpy).toHaveBeenCalledTimes(1))
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(localStorage.getItem('pendingInviteToken')).toBeNull()
    expect(useAppStore.getState().selectedGroupId).toBeNull()
  })

  it('exposes profile-sync failures and retries without showing an empty account', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }
    h.mockGetToken.mockRejectedValueOnce(new Error('token unavailable'))

    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((value) => { authRef = value })

    await waitFor(() => expect(authRef?.authError?.message).toBe('token unavailable'))
    expect(authRef?.person).toBeNull()

    h.mockGetToken.mockResolvedValue('jwt-token-recovered')
    act(() => authRef!.retryAuth())

    await waitFor(() => expect(authRef?.person?.id).toBe('person-1'))
    expect(authRef?.authError).toBeNull()
    expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-recovered')
  })

  it('shows the remembered profile on a repeat open before ensure_my_person answers', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }
    localStorage.setItem('kb.person.v1', JSON.stringify({
      clerkUserId: 'clerk-user-1',
      person: { id: 'person-1', name: 'Cached Name', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' },
    }))
    let release!: () => void
    h.mockEnsureUserExists.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ id: 'person-1', name: 'Fresh Name', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' })
    }))

    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((value) => { authRef = value })

    await waitFor(() => expect(authRef?.person?.name).toBe('Cached Name'))
    expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-v1')

    await act(async () => { release() })
    await waitFor(() => expect(authRef?.person?.name).toBe('Fresh Name'))
    expect(JSON.parse(localStorage.getItem('kb.person.v1')!).person.name).toBe('Fresh Name')
  })

  it('ignores a remembered profile that belongs to another account', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }
    localStorage.setItem('kb.person.v1', JSON.stringify({
      clerkUserId: 'clerk-user-2',
      person: { id: 'person-2', name: 'Someone Else', avatarUrl: '', email: 'x@example.com', authUserId: 'clerk-user-2' },
    }))
    const seen: (string | undefined)[] = []
    renderWithProvider((value) => { seen.push(value.person?.id) })

    await waitFor(() => expect(seen.at(-1)).toBe('person-1'))
    expect(seen).not.toContain('person-2')
  })

  it('forgets the remembered profile when the sync fails', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }
    localStorage.setItem('kb.person.v1', JSON.stringify({
      clerkUserId: 'clerk-user-1',
      person: { id: 'person-1', name: 'Cached Name', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' },
    }))
    h.mockEnsureUserExists.mockRejectedValue(new Error('rpc down'))

    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((value) => { authRef = value })

    await waitFor(() => expect(authRef?.authError?.message).toBe('rpc down'))
    expect(authRef?.person).toBeNull()
    expect(localStorage.getItem('kb.person.v1')).toBeNull()
  })

  it('still clears the WebView session when native sign-out fails', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }
    h.clearNativeClerkSessionSpy.mockRejectedValue(new Error('native failure'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((v) => { authRef = v })
    await waitFor(() => expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith('jwt-token-v1'))

    await act(async () => {
      await authRef!.signOut()
    })

    expect(h.mockSignOut).toHaveBeenCalledTimes(1)
    expect(consoleError).toHaveBeenCalledWith(
      'Native Clerk sign-out error:',
      expect.any(Error),
    )
    consoleError.mockRestore()
  })

  it('does not clear native Clerk on an initially signed-out launch', async () => {
    renderWithProvider()

    await waitFor(() => expect(h.setRealtimeAuthSpy).toHaveBeenCalledWith(null))
    expect(h.clearNativeClerkSessionSpy).not.toHaveBeenCalled()
  })

  it('stops refreshing after unmount (no leaked interval)', async () => {
    h.clerkState.user = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }
    h.clerkState.session = { id: 'sess-1' }

    const { unmount } = renderWithProvider()
    await waitFor(() => expect(h.setRealtimeAuthSpy).toHaveBeenCalledTimes(1))

    unmount()

    // After unmount, fake-advance past two refresh windows and confirm no ticks.
    vi.useFakeTimers()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000)
    })

    expect(h.setRealtimeAuthSpy).toHaveBeenCalledTimes(1)
  })
})

// --- Saved groups first --------------------------------------------------------

const SNAPSHOT = {
  clerkUserId: 'clerk-user-1',
  person: { id: 'person-1', name: 'Saved Name', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' },
  savedAt: 1_700_000_000_000,
  data: {
    groups: [{ id: 'g1', name: 'Goa trip', members: ['person-1'] }],
    transactions: [{ id: 't1', groupId: 'g1', amount: 100 }],
  },
}
const signedInUser = { id: 'clerk-user-1', primaryEmailAddress: { emailAddress: 'test@example.com' }, fullName: 'Test User' }

describe('SupabaseAuthContext — saved groups first', () => {
  beforeEach(() => {
    localStorage.setItem('kb.snapshot.v1', JSON.stringify(SNAPSHOT))
    h.clerkState.isUserLoaded = false
    h.clerkState.isSessionLoaded = false
  })

  it('shows the saved groups before Clerk has loaded, with fetching held back', () => {
    let authRef: ReturnType<typeof useAuth> | undefined
    renderWithProvider((value) => { authRef = value })

    expect(authRef?.isPreview).toBe(true)
    expect(authRef?.person?.id).toBe('person-1')
    expect(queryClient.getQueryData(['groups', 'person-1'])).toEqual(SNAPSHOT.data.groups)
    expect(queryClient.getQueryState(['groups', 'person-1'])?.dataUpdatedAt).toBe(1)
    expect(h.holdTokenRequestsSpy).toHaveBeenCalled()
  })

  it('throws the saved copy away when Clerk says nobody is signed in', async () => {
    let authRef: ReturnType<typeof useAuth> | undefined
    const view = renderWithProvider((value) => { authRef = value })
    expect(authRef?.isPreview).toBe(true)

    h.clerkState.isUserLoaded = true
    h.clerkState.isSessionLoaded = true
    view.rerender(<SupabaseAuthProvider><Probe onAuth={(value) => { authRef = value }} /></SupabaseAuthProvider>)

    await waitFor(() => expect(authRef?.isPreview).toBe(false))
    expect(authRef?.person).toBeNull()
    expect(localStorage.getItem('kb.snapshot.v1')).toBeNull()
    expect(queryClient.getQueryData(['groups', 'person-1'])).toBeUndefined()
    expect(h.releaseTokenRequestsSpy).toHaveBeenCalled()
  })

  it('throws the saved copy away when a different account signs in', async () => {
    h.clerkState.isUserLoaded = true
    h.clerkState.isSessionLoaded = true
    h.clerkState.user = { ...signedInUser, id: 'clerk-user-2' }
    h.clerkState.session = { id: 'sess-2' }
    h.mockEnsureUserExists.mockResolvedValue({ id: 'person-2', name: 'Other', avatarUrl: '', email: 'o@example.com', authUserId: 'clerk-user-2' })

    const seen: (string | undefined)[] = []
    renderWithProvider((value) => { seen.push(value.person?.id) })

    await waitFor(() => expect(seen.at(-1)).toBe('person-2'))
    expect(seen).not.toContain('person-1')
    expect(localStorage.getItem('kb.snapshot.v1')).toBeNull()
  })

  it('keeps the preview for the same account until the real profile arrives', async () => {
    let authRef: ReturnType<typeof useAuth> | undefined
    let release!: () => void
    h.mockEnsureUserExists.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ id: 'person-1', name: 'Fresh Name', avatarUrl: '', email: 'test@example.com', authUserId: 'clerk-user-1' })
    }))
    const view = renderWithProvider((value) => { authRef = value })

    h.clerkState.isUserLoaded = true
    h.clerkState.isSessionLoaded = true
    h.clerkState.user = signedInUser
    h.clerkState.session = { id: 'sess-1' }
    view.rerender(<SupabaseAuthProvider><Probe onAuth={(value) => { authRef = value }} /></SupabaseAuthProvider>)

    await waitFor(() => expect(h.mockEnsureUserExists).toHaveBeenCalled())
    expect(authRef?.isPreview).toBe(true)
    expect(authRef?.person?.id).toBe('person-1')

    await act(async () => { release() })
    await waitFor(() => expect(authRef?.person?.name).toBe('Fresh Name'))
    expect(authRef?.isPreview).toBe(false)
    expect(localStorage.getItem('kb.snapshot.v1')).not.toBeNull()
  })

  it('does not preview on an invite link', () => {
    window.history.pushState({}, '', '/invite/abc')
    try {
      let authRef: ReturnType<typeof useAuth> | undefined
      renderWithProvider((value) => { authRef = value })
      expect(authRef?.isPreview).toBe(false)
      expect(authRef?.person).toBeNull()
    } finally {
      window.history.pushState({}, '', '/')
    }
  })
})
