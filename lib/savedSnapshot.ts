import type { QueryClient } from '@tanstack/react-query';
import type { Group, PaymentSource, Person, Transaction } from '../types';
import { qk } from '../services/queries';
import { isSsoFlowPending } from '../utils/nativeDeepLinks';

/**
 * "Saved groups first": a copy of the signed-in user's home data kept on this
 * device, so the next open can show groups straight away while Clerk signs in
 * in the background. It is only ever shown read-through: queries stay off and
 * nothing is fetched until sign-in confirms the same account, then fresh data
 * replaces it. Cleared on sign-out, on a different account, or on any sign-in
 * failure.
 */
const SNAPSHOT_KEY = 'kb.snapshot.v1';
const MAX_BYTES = 1_500_000;

export interface SavedSnapshot {
  clerkUserId: string;
  person: Person;
  savedAt: number;
  data: {
    groups?: Group[];
    transactions?: Transaction[];
    paymentSources?: PaymentSource[];
    people?: Person[];
  };
}

export const readSnapshot = (): SavedSnapshot | null => {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSnapshot;
    if (!parsed?.clerkUserId || !parsed?.person?.id || !parsed?.data) return null;
    // Balances come from the expense list, so both must be there.
    if (!Array.isArray(parsed.data.groups) || !Array.isArray(parsed.data.transactions)) return null;
    return parsed;
  } catch {
    return null;
  }
};

export const writeSnapshot = (snapshot: SavedSnapshot): void => {
  try {
    const json = JSON.stringify(snapshot);
    // Very long histories are not saved: the open simply waits for sign-in.
    if (json.length > MAX_BYTES) {
      localStorage.removeItem(SNAPSHOT_KEY);
      return;
    }
    localStorage.setItem(SNAPSHOT_KEY, json);
  } catch {
    // Storage full or blocked: the next open simply waits for sign-in.
  }
};

export const clearSnapshot = (): void => {
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
  } catch {
    // ignore
  }
};

/** Put the saved data into the query cache, marked as stale so it always refetches once allowed. */
export const seedQueryCache = (qc: QueryClient, snapshot: SavedSnapshot): void => {
  const personId = snapshot.person.id;
  const opts = { updatedAt: 1 };
  const { groups, transactions, paymentSources, people } = snapshot.data;
  if (groups) qc.setQueryData(qk.groups(personId), groups, opts);
  if (transactions) qc.setQueryData(qk.transactions(personId), transactions, opts);
  if (paymentSources) qc.setQueryData(qk.paymentSources(personId), paymentSources, opts);
  if (people) qc.setQueryData(qk.people(personId), people, opts);
};

/** Only preview on a plain open of the app, never mid sign-in or on an invite link. */
export const isPlainAppOpen = (): boolean => {
  if (typeof window === 'undefined') return false;
  const { pathname, search, hash } = window.location;
  if (pathname !== '/' && pathname !== '') return false;
  if (/__clerk_/.test(search + hash)) return false;
  return !isSsoFlowPending();
};
