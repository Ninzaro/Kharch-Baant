import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: vi.fn(() => false),
    getPlatform: vi.fn(() => 'web'),
  },
  registerPlugin: vi.fn(() => ({
    signInWithGoogle: vi.fn(),
    signUpWithGoogle: vi.fn(),
    signOut: vi.fn(),
  })),
  WebPlugin: class WebPlugin {},
}));

vi.mock('../../../services/clerkNativeAuth', () => ({
  default: {
    signInWithGoogle: vi.fn(),
    signUpWithGoogle: vi.fn(),
    signOut: vi.fn(),
  },
}));



vi.mock('../../../utils/env', () => ({
  getEnvValue: vi.fn((key: string) => {
    if (key === 'VITE_SUPABASE_URL') return 'https://example.supabase.co';
    if (key === 'VITE_SUPABASE_ANON_KEY') return 'anon-key';
    if (key === 'VITE_CLERK_PUBLISHABLE_KEY') return 'pk_live_test';
    return undefined;
  }),
}));

import { Capacitor } from '@capacitor/core';
import ClerkNativeAuth from '../../../services/clerkNativeAuth';
import {
  completeNativeGoogleSignIn,
  completeNativeGoogleSignUp,
  clearNativeClerkSession,
  consumeSignInTicket,
  finishPendingNativeSignOut,
  isAndroidNativeApp,
  nativeBridgeUrl,
} from '../../../services/nativeAuthBridge';

describe('nativeAuthBridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('web');
  });

  it('selects the native bridge only on Capacitor Android', () => {
    expect(isAndroidNativeApp()).toBe(false);

    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
    expect(isAndroidNativeApp()).toBe(false);

    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    expect(isAndroidNativeApp()).toBe(true);
  });

  it('clears the persisted Clerk session only on native Android', async () => {
    await clearNativeClerkSession();
    expect(ClerkNativeAuth.signOut).not.toHaveBeenCalled();

    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    vi.mocked(ClerkNativeAuth.signOut).mockResolvedValue(undefined);

    await clearNativeClerkSession();

    expect(ClerkNativeAuth.signOut).toHaveBeenCalledTimes(1);
  });

  it('retries a failed native sign-out before the next sign-in, and only then', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
    vi.mocked(ClerkNativeAuth.signOut).mockRejectedValueOnce(new Error('bridge down'));

    await expect(clearNativeClerkSession()).rejects.toThrow('bridge down');
    expect(localStorage.getItem('kb-native-signout-pending')).toBe('1');

    vi.mocked(ClerkNativeAuth.signOut).mockResolvedValue(undefined);
    await finishPendingNativeSignOut();
    expect(ClerkNativeAuth.signOut).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('kb-native-signout-pending')).toBeNull();

    await finishPendingNativeSignOut();
    expect(ClerkNativeAuth.signOut).toHaveBeenCalledTimes(2);
  });

  it('builds the existing Supabase Edge Function URL', () => {
    expect(nativeBridgeUrl('https://example.supabase.co/')).toBe(
      'https://example.supabase.co/functions/v1/native-bridge'
    );
  });

  it('activates the clerk-react session from a completed ticket sign-in', async () => {
    const signIn = {
      create: vi.fn().mockResolvedValue({
        status: 'complete',
        createdSessionId: 'sess_webview_1',
      }),
    };
    const setActive = vi.fn().mockResolvedValue(undefined);

    await consumeSignInTicket(signIn, setActive, 'sit_ticket');

    expect(signIn.create).toHaveBeenCalledWith({
      strategy: 'ticket',
      ticket: 'sit_ticket',
    });
    expect(setActive).toHaveBeenCalledWith({ session: 'sess_webview_1' });
  });

  it('does not call setActive when the ticket sign-in is incomplete', async () => {
    const signIn = {
      create: vi.fn().mockResolvedValue({
        status: 'needs_first_factor',
        createdSessionId: null,
      }),
    };
    const setActive = vi.fn();

    await expect(consumeSignInTicket(signIn, setActive, 'sit_ticket')).rejects.toThrow(
      /did not complete/
    );
    expect(setActive).not.toHaveBeenCalled();
  });

  it('orchestrates native Clerk oauth_google → backend ticket → clerk-react', async () => {
    vi.mocked(ClerkNativeAuth.signInWithGoogle).mockResolvedValue({
      token: 'native-session-jwt',
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: 'sit_one_time' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const signIn = {
      create: vi.fn().mockResolvedValue({
        status: 'complete',
        createdSessionId: 'sess_webview_2',
      }),
    };
    const setActive = vi.fn().mockResolvedValue(undefined);

    await completeNativeGoogleSignIn({ signIn, setActive });

    expect(ClerkNativeAuth.signInWithGoogle).toHaveBeenCalledWith({
      publishableKey: 'pk_live_test',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.supabase.co/functions/v1/native-bridge',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer native-session-jwt',
          apikey: 'anon-key',
        }),
      })
    );
    expect(signIn.create).toHaveBeenCalledWith({
      strategy: 'ticket',
      ticket: 'sit_one_time',
    });
    expect(setActive).toHaveBeenCalledWith({ session: 'sess_webview_2' });

    vi.unstubAllGlobals();
  });

  it('uses the separate native Clerk sign-up method before the same ticket bridge', async () => {
    vi.mocked(ClerkNativeAuth.signUpWithGoogle).mockResolvedValue({
      token: 'native-sign-up-jwt',
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ticket: 'sit_sign_up' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const signIn = {
      create: vi.fn().mockResolvedValue({
        status: 'complete',
        createdSessionId: 'sess_webview_sign_up',
      }),
    };
    const setActive = vi.fn().mockResolvedValue(undefined);

    await completeNativeGoogleSignUp({ signIn, setActive });

    expect(ClerkNativeAuth.signUpWithGoogle).toHaveBeenCalledWith({
      publishableKey: 'pk_live_test',
    });
    expect(ClerkNativeAuth.signInWithGoogle).not.toHaveBeenCalled();
    expect(signIn.create).toHaveBeenCalledWith({
      strategy: 'ticket',
      ticket: 'sit_sign_up',
    });
    expect(setActive).toHaveBeenCalledWith({ session: 'sess_webview_sign_up' });

    vi.unstubAllGlobals();
  });
});
