import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as Sentry from '@sentry/react';
import { useUser, useClerk, useSession } from '@clerk/clerk-react';
import { ensureUserExists } from '../services/supabaseApiService';
import {
  getClerkSupabaseToken,
  setRealtimeAuth,
  setClerkTokenGetter,
  holdTokenRequestsUntilSignedIn,
  releaseTokenRequests,
} from '../lib/supabase';
import {
  SavedSnapshot,
  clearSnapshot,
  isPlainAppOpen,
  readSnapshot,
  seedQueryCache,
} from '../lib/savedSnapshot';
import { queryClient } from '../lib/queryClient';
import { useAppStore } from '../store/appStore';
import { Person } from '../types';
import { clearNativeClerkSession } from '../services/nativeAuthBridge';
import { pendingCount, setOutboxOwner } from '../lib/outbox';

/**
 * Clerk JWTs default to a 60s TTL. We re-push the token into Supabase Realtime
 * slightly before expiry so the long-lived WS connection never loses its RLS
 * context. Clerk's `getToken()` caches internally and returns a fresh JWT once
 * the old one is within ~10s of expiry.
 */
const REALTIME_AUTH_REFRESH_MS = 50_000;

/**
 * The signed-in user's own Person row, remembered on this device so a repeat
 * open can skip the "Syncing profile..." screen. ensure_my_person still runs
 * on every open and replaces it; a failure there still shows AuthFailureScreen.
 * Keyed by Clerk user id, so another account on the device never reuses it.
 * Holds only the user's own profile; data access still goes through the JWT.
 */
const PERSON_CACHE_KEY = 'kb.person.v1';

export const readCachedPerson = (clerkUserId: string): Person | null => {
  try {
    const raw = localStorage.getItem(PERSON_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.clerkUserId !== clerkUserId || !parsed?.person?.id) return null;
    return parsed.person as Person;
  } catch {
    return null;
  }
};

const writeCachedPerson = (clerkUserId: string, person: Person): void => {
  try {
    localStorage.setItem(PERSON_CACHE_KEY, JSON.stringify({ clerkUserId, person }));
  } catch {
    // Storage full or blocked: the next open just waits for the sync again.
  }
};

const clearCachedPerson = (): void => {
  try {
    localStorage.removeItem(PERSON_CACHE_KEY);
  } catch {
    // ignore
  }
};

interface AuthContextType {
  user: any | null; // Clerk User
  person: Person | null;
  /**
   * True while saved groups from this device are shown before sign-in has
   * confirmed the account. Queries and realtime stay off until it is false.
   */
  isPreview: boolean;
  session: any | null; // Clerk Session
  loading: boolean;
  isSyncing: boolean;
  authError: Error | null;
  retryAuth: () => void;
  signOut: () => Promise<void>;
  updateLocalPerson: (updated: Person) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const SupabaseAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoaded: isUserLoaded } = useUser();
  const { session, isLoaded: isSessionLoaded } = useSession();
  const { signOut: clerkSignOut } = useClerk();
  
  const [person, setPerson] = useState<Person | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState<Error | null>(null);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const hadWebSessionRef = useRef(false);
  const nativeSignOutHandledRef = useRef(false);
  
  const loading = !isUserLoaded || !isSessionLoaded;

  // Saved groups first: read once, before the app's first render.
  const [preview, setPreview] = useState<SavedSnapshot | null>(() => {
    if (!isPlainAppOpen()) return null;
    const snapshot = readSnapshot();
    if (!snapshot) return null;
    seedQueryCache(queryClient, snapshot);
    holdTokenRequestsUntilSignedIn();
    return snapshot;
  });

  const endPreview = useCallback((discard: boolean) => {
    if (discard) {
      clearSnapshot();
      clearCachedPerson();
      queryClient.clear();
    }
    setPreview(null);
    releaseTokenRequests();
  }, []);

  // Stop the preview as soon as sign-in has an answer: the real profile, no
  // account, another account, or a failure. Only the matching account keeps
  // what is on screen; anything else throws the saved copy away.
  useEffect(() => {
    if (!preview) return;
    if (!isUserLoaded) return;
    if (!user || user.id !== preview.clerkUserId) {
      endPreview(true);
    }
  }, [preview, user, isUserLoaded, endPreview]);

  // Offline changes belong to the account that made them. A new account on
  // this phone never sees or sends them; the same account picks them up again.
  useEffect(() => {
    if (!isUserLoaded) return;
    const changed = setOutboxOwner(user?.id ?? null);
    if (changed && user && pendingCount() > 0) {
      void import('../lib/resumeSync').then(({ resumeAfterBackground }) => resumeAfterBackground());
    }
  }, [isUserLoaded, user]);

  const clearSignedOutClientState = useCallback(() => {
    setOutboxOwner(null);
    queryClient.clear();
    localStorage.removeItem('pendingInviteToken');
    clearCachedPerson();
    clearSnapshot();
    useAppStore.getState().setSelectedGroupId(null);
    setPerson(null);
    setAuthError(null);
    setIsSyncing(false);
  }, []);

  useEffect(() => {
    if (!session) {
      setClerkTokenGetter(null);
      return undefined;
    }
    setClerkTokenGetter((opts) => session.getToken({ skipCache: opts?.skipCache }));
    return () => setClerkTokenGetter(null);
  }, [session]);

  useEffect(() => {
    if (!isSessionLoaded) return;

    if (session) {
      hadWebSessionRef.current = true;
      nativeSignOutHandledRef.current = false;
      return;
    }

    if (!hadWebSessionRef.current) return;

    clearSignedOutClientState();

    if (nativeSignOutHandledRef.current) return;

    nativeSignOutHandledRef.current = true;
    clearNativeClerkSession().catch((error) => {
      nativeSignOutHandledRef.current = false;
      console.error('Native Clerk sign-out error:', error);
    });
  }, [session, isSessionLoaded, clearSignedOutClientState]);

  useEffect(() => {
    let cancelled = false;
    let refreshTimer: ReturnType<typeof setInterval> | null = null;

    const syncUser = async () => {
      if (user) {
        setIsSyncing(true);
        setAuthError(null);
        try {
          // 1. Prime Supabase Realtime with the Clerk JWT BEFORE resolving the
          //    Person. App.tsx mounts realtime bridges keyed on `personId`;
          //    if we resolved the Person first, those bridges could open
          //    unauthenticated WS channels and miss events. Order matters.
          const token = await getClerkSupabaseToken();
          if (cancelled) return;
          await setRealtimeAuth(token);
          if (cancelled) return;

          // 1b. Repeat open on this device: show the app straight away with
          //     the remembered profile while step 2 confirms it.
          const cached = readCachedPerson(user.id);
          if (cached) setPerson(cached);

          // 2. Upsert the Clerk user into the Supabase `people` table.
          const primaryEmail = user.primaryEmailAddress?.emailAddress || '';
          const fullName = user.fullName || primaryEmail.split('@')[0];
          const userProfile = await ensureUserExists(
            user.id,
            fullName,
            primaryEmail
          );
          if (cancelled) return;
          setPerson(userProfile);
          writeCachedPerson(user.id, userProfile);
          setPreview(null);

          // 3. Refresh the Realtime JWT before Clerk's 60s TTL expires so the
          //    WS connection's RLS context stays valid. The timer is owned by
          //    this effect and cleared on re-run or unmount.
          refreshTimer = setInterval(async () => {
            try {
              const freshToken = await getClerkSupabaseToken();
              await setRealtimeAuth(freshToken);
            } catch (err) {
              console.warn('Failed to refresh Realtime auth token:', err);
            }
          }, REALTIME_AUTH_REFRESH_MS);
        } catch (error) {
          console.error('Error syncing user profile:', error);
          if (!cancelled) {
            const authFailure = error instanceof Error
              ? error
              : new Error('Unable to authenticate your account.');
            setPerson(null);
            clearCachedPerson();
            clearSnapshot();
            setPreview(null);
            setAuthError(authFailure);
            Sentry.captureException(authFailure);
          }
        } finally {
          if (!cancelled) setIsSyncing(false);
        }
      } else if (isUserLoaded) {
        // No user — drop Realtime back to anonymous and clear local state.
        await setRealtimeAuth(null);
        if (cancelled) return;
        setPerson(null);
        setAuthError(null);
        setIsSyncing(false);
      }
    };

    syncUser();

    return () => {
      cancelled = true;
      if (refreshTimer) clearInterval(refreshTimer);
    };
  }, [user, isUserLoaded, syncAttempt]);

  const retryAuth = () => setSyncAttempt((attempt) => attempt + 1);

  const signOut = async () => {
    try {
      // Drop Realtime auth first (fail-closed): if Clerk sign-out fails
      // downstream, we still don't want the old JWT driving WS subscriptions.
      await setRealtimeAuth(null);

      try {
        await clearNativeClerkSession();
        nativeSignOutHandledRef.current = true;
      } catch (error) {
        // WebView logout must still complete. The session-transition effect
        // gets one more opportunity to clear the persisted native session.
        nativeSignOutHandledRef.current = false;
        console.error('Native Clerk sign-out error:', error);
      }

      await clerkSignOut();
      clearSignedOutClientState();
      window.location.replace('/');
    } catch (err) {
      console.error('Sign out error:', err);
    }
  };

  const updateLocalPerson = (updated: Person) => {
    setPerson(updated);
  };

  // The saved profile stands in only for the same account, and only until
  // the real one arrives.
  const previewPerson =
    preview && !person && (!isUserLoaded || user?.id === preview.clerkUserId)
      ? preview.person
      : null;
  const isPreview = Boolean(previewPerson);

  return (
    <AuthContext.Provider
      value={{
        user,
        person: person ?? previewPerson,
        isPreview,
        session,
        loading,
        isSyncing,
        authError,
        retryAuth,
        signOut,
        updateLocalPerson,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within a SupabaseAuthProvider');
  }
  return context;
};

