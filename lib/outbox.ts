import type { QueryClient } from '@tanstack/react-query';
import type { Transaction } from '../types';
import type { SettlementWriteContext } from '../services/supabaseApiService';
import { randomId } from './uuid';

const KEY = 'kb-outbox-v1';
/** Set once saved writes from before per-account owners have been handed to an account. */
const OWNED_KEY = 'kb-outbox-owned-v2';
const MAX = 200;
const TIMEOUT_MS = 20_000;

export class SyncTimeoutError extends Error {
  constructor() {
    super('Sync timed out');
    this.name = 'SyncTimeoutError';
  }
}

export type MoneyWrite =
  | {
      kind: 'add';
      groupId: string;
      transactionId: string;
      transaction: Omit<Transaction, 'id' | 'groupId'>;
    }
  | {
      kind: 'update';
      transactionId: string;
      patch: Partial<Omit<Transaction, 'id' | 'groupId'>>;
      blocked?: boolean;
    }
  | { kind: 'delete'; transactionId: string }
  | {
      kind: 'settle';
      groupId: string;
      transaction: Omit<Transaction, 'id' | 'groupId'>;
      context: SettlementWriteContext;
    };

/** owner: the Clerk user id of the account that made the change on this device. */
type StoredWrite = MoneyWrite & { id: string; at: number; owner?: string };

let sessionOnly = false;
let memory: StoredWrite[] | null = null;
let owner: string | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function load(): StoredWrite[] {
  if (sessionOnly && memory) return memory;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) as StoredWrite[] : [];
    memory = Array.isArray(parsed) ? parsed : [];
    return memory;
  } catch {
    sessionOnly = true;
    memory = memory ?? [];
    return memory;
  }
}

/** The signed-in account's saved writes. Other accounts' writes stay put and unseen. */
function mine(): StoredWrite[] {
  if (!owner) return [];
  return load().filter((item) => item.owner === owner);
}

function others(): StoredWrite[] {
  return load().filter((item) => !owner || item.owner !== owner);
}

/**
 * Ties saved offline changes to the signed-in account (null when signed out).
 * Only that account sees and syncs them, so on a shared phone the next person
 * never sends the last person's changes. Returns true when the account changed.
 */
export function setOutboxOwner(next: string | null): boolean {
  if (owner === next) return false;
  owner = next;
  if (next) adoptUnownedWrites(next);
  notify();
  return true;
}

/** Writes saved before this release had no owner: hand them, once, to the first account to sign in. */
function adoptUnownedWrites(next: string): void {
  try {
    if (localStorage.getItem(OWNED_KEY)) return;
    localStorage.setItem(OWNED_KEY, '1');
  } catch {
    return;
  }
  const items = load();
  if (items.some((item) => !item.owner)) {
    save(items.map((item) => (item.owner ? item : { ...item, owner: next })));
  }
}

function save(items: StoredWrite[]): boolean {
  const next = items.slice(-MAX);
  memory = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    sessionOnly = false;
    notify();
    return true;
  } catch {
    sessionOnly = true;
    notify();
    return false;
  }
}

export function outboxKeepsAfterRestart(): boolean {
  load();
  return !sessionOnly;
}

export function pendingCount(): number {
  return mine().length;
}

export function listWrites(): MoneyWrite[] {
  return mine().map(({ at: _at, id: _id, owner: _owner, ...write }) => write);
}

/** A failed request that never reached a definite server answer. */
export function isQueuedNetworkError(error: unknown): boolean {
  if (error instanceof SyncTimeoutError) return true;
  if (error instanceof TypeError) return true;
  if (!error || typeof error !== 'object') return false;
  const named = error as { name?: string; message?: string; code?: string; status?: number };
  if (named.code) return false;
  if (typeof named.status === 'number' && named.status >= 400) return false;
  if (named.name === 'AuthRetryableFetchError') return true;
  const message = named.message ?? '';
  return /failed to fetch|networkerror|network request failed|load failed|the internet connection appears to be offline/i.test(message);
}

export function withSyncTimeout<T>(work: Promise<T>, ms = TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SyncTimeoutError()), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function offlineSavedMessage(): string {
  return outboxKeepsAfterRestart()
    ? 'Saved on this phone. It will sync when you are back online.'
    : 'Saved until you close the app. Allow site data for SplitFool to keep offline changes after a restart.';
}

function writeId(write: MoneyWrite): string {
  return write.kind === 'settle' ? write.context.transactionId : write.transactionId;
}

export function enqueueWrite(write: MoneyWrite): { persisted: boolean } {
  if (!owner) return { persisted: false };
  const kept = others();
  const items = mine();
  const id = writeId(write);
  if (write.kind === 'delete' && items.some((item) => item.kind === 'add' && item.transactionId === id)) {
    return { persisted: save([...kept, ...items.filter((item) => writeId(item) !== id)]) };
  }
  if (write.kind === 'update') {
    const add = items.find((item) => item.kind === 'add' && item.transactionId === id);
    if (add && add.kind === 'add') {
      return {
        persisted: save([...kept, ...items.map((item) => (
          item.kind === 'add' && item.transactionId === id
            ? { ...item, transaction: { ...item.transaction, ...write.patch } }
            : item
        ))]),
      };
    }
  }
  const rest = items.filter((item) => writeId(item) !== id);
  return { persisted: save([...kept, ...rest, { ...write, id: randomId(), at: Date.now(), owner }]) };
}

export function overlayPendingTransactions(rows: Transaction[]): Transaction[] {
  let next = rows.slice();
  for (const write of mine()) {
    if (write.kind === 'delete') {
      next = next.filter((row) => row.id !== write.transactionId);
      continue;
    }
    if (write.kind === 'update') {
      next = next.map((row) => (
        row.id === write.transactionId ? { ...row, ...write.patch, pendingSync: true } : row
      ));
      continue;
    }
    const pendingId = writeId(write);
    if (!next.some((row) => row.id === pendingId)) {
      next.unshift({
        ...write.transaction,
        id: pendingId,
        groupId: write.groupId,
        pendingSync: true,
      });
    } else {
      next = next.map((row) => (
        row.id === pendingId ? { ...row, pendingSync: true } : row
      ));
    }
  }
  return next;
}

export function reapplyPendingToCache(queryClient: QueryClient): void {
  const entries = queryClient.getQueriesData<Transaction[]>({ queryKey: ['transactions'] });
  for (const [key, rows] of entries) {
    if (!rows) continue;
    queryClient.setQueryData(key, overlayPendingTransactions(rows));
  }
}

export interface FlushHandlers {
  add(write: Extract<MoneyWrite, { kind: 'add' }>): Promise<unknown>;
  update(write: Extract<MoneyWrite, { kind: 'update' }>): Promise<unknown>;
  delete(write: Extract<MoneyWrite, { kind: 'delete' }>): Promise<unknown>;
  settle(write: Extract<MoneyWrite, { kind: 'settle' }>): Promise<unknown>;
  onBlocked(): void;
  onSettlementConflict(): void;
}

function isBalanceConflict(error: unknown): boolean {
  const named = error as { code?: string; message?: string };
  return named?.code === '40001' || /balances changed/i.test(named?.message ?? '');
}

function isEditConflict(error: unknown): boolean {
  return /changed by someone else/i.test((error as { message?: string })?.message ?? '');
}

export async function flushOutbox(handlers: FlushHandlers): Promise<void> {
  const account = owner;
  const items = mine();
  for (const item of items) {
    // Stop if the account changed mid-sync: the rest belong to whoever made them.
    if (!account || owner !== account) return;
    if (item.kind === 'update' && item.blocked) continue;
    try {
      if (item.kind === 'add') await handlers.add(item);
      else if (item.kind === 'update') await handlers.update(item);
      else if (item.kind === 'delete') await handlers.delete(item);
      else await handlers.settle(item);
      save(load().filter((stored) => stored.id !== item.id));
    } catch (error) {
      if (item.kind === 'settle' && isBalanceConflict(error)) {
        save(load().filter((stored) => stored.id !== item.id));
        handlers.onSettlementConflict();
        continue;
      }
      if (item.kind === 'update' && isEditConflict(error)) {
        save(load().map((stored) => (
          stored.id === item.id && stored.kind === 'update' ? { ...stored, blocked: true } : stored
        )));
        handlers.onBlocked();
        continue;
      }
      if (isQueuedNetworkError(error)) return;
      if (item.kind === 'update') {
        save(load().map((stored) => (
          stored.id === item.id && stored.kind === 'update' ? { ...stored, blocked: true } : stored
        )));
        handlers.onBlocked();
        continue;
      }
      return;
    }
  }
}

/** Test helper. Tests act as one signed-in account unless they pass another. */
export function resetOutboxForTests(account: string | null = 'test-user'): void {
  sessionOnly = false;
  memory = [];
  owner = account;
  try {
    localStorage.removeItem(KEY);
    localStorage.setItem(OWNED_KEY, '1');
  } catch {
    sessionOnly = true;
  }
  notify();
}
