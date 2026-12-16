import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enqueueWrite,
  flushOutbox,
  isQueuedNetworkError,
  listWrites,
  overlayPendingTransactions,
  pendingCount,
  resetOutboxForTests,
  setOutboxOwner,
  SyncTimeoutError,
} from '../../../lib/outbox';
import type { Transaction } from '../../../types';

const expense = {
  description: 'Dinner',
  amount: 10,
  paidById: 'a',
  split: { mode: 'equal' as const, participants: [{ personId: 'a', value: 1 }] },
  date: '2026-10-01',
  tag: 'Food' as const,
  type: 'expense' as const,
};

describe('outbox', () => {
  beforeEach(() => {
    resetOutboxForTests();
  });

  it('stores a lost request and ignores a money-rule error', () => {
    expect(isQueuedNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isQueuedNetworkError(new SyncTimeoutError())).toBe(true);
    expect(isQueuedNetworkError(new Error('payers must sum exactly to amount'))).toBe(false);
    expect(isQueuedNetworkError({ code: '23514', message: 'payers must sum exactly to amount' })).toBe(false);

    enqueueWrite({ kind: 'add', groupId: 'g1', transactionId: 't1', transaction: expense });
    expect(listWrites().map((write) => write.kind)).toEqual(['add']);
  });

  it('flushes in order, drops a stale settlement, and does not retry a blocked edit', async () => {
    enqueueWrite({ kind: 'add', groupId: 'g1', transactionId: 't1', transaction: expense });
    enqueueWrite({
      kind: 'settle',
      groupId: 'g1',
      transaction: { ...expense, type: 'settlement' },
      context: {
        transactionId: 's1',
        expectedPayerBalanceMinor: 0,
        expectedReceiverBalanceMinor: 0,
      },
    });
    enqueueWrite({
      kind: 'update',
      transactionId: 't2',
      patch: { description: 'Lunch', updatedAt: '2026-10-01T00:00:00.000Z' },
    });

    const order: string[] = [];
    const handlers = {
      add: vi.fn(async () => { order.push('add'); }),
      update: vi.fn(async () => {
        order.push('update');
        throw new Error('This expense was changed by someone else. Reload and try again.');
      }),
      delete: vi.fn(async () => { order.push('delete'); }),
      settle: vi.fn(async () => {
        order.push('settle');
        throw Object.assign(new Error('Balances changed. Reload before recording this settlement.'), { code: '40001' });
      }),
      onBlocked: vi.fn(),
      onSettlementConflict: vi.fn(),
    };

    await flushOutbox(handlers);
    expect(order).toEqual(['add', 'settle', 'update']);
    expect(handlers.onSettlementConflict).toHaveBeenCalledTimes(1);
    expect(handlers.onBlocked).toHaveBeenCalledTimes(1);
    expect(listWrites()).toEqual([
      expect.objectContaining({ kind: 'update', transactionId: 't2', blocked: true }),
    ]);

    handlers.update.mockClear();
    await flushOutbox(handlers);
    expect(handlers.update).not.toHaveBeenCalled();
  });

  it('treats a matching lost update as done when the handler succeeds', async () => {
    const patch: Partial<Omit<Transaction, 'id' | 'groupId'>> = { description: 'Dinner', amount: 10 };
    enqueueWrite({ kind: 'update', transactionId: 't1', patch });
    await flushOutbox({
      add: async () => undefined,
      update: async () => undefined,
      delete: async () => undefined,
      settle: async () => undefined,
      onBlocked: () => undefined,
      onSettlementConflict: () => undefined,
    });
    expect(listWrites()).toEqual([]);
  });

  describe('on a shared phone', () => {
    const handlers = () => ({
      add: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
      settle: vi.fn().mockResolvedValue(undefined),
      onBlocked: vi.fn(),
      onSettlementConflict: vi.fn(),
    });

    it('never shows or sends one account\'s offline changes as another', async () => {
      resetOutboxForTests('user_asha');
      enqueueWrite({ kind: 'add', groupId: 'g1', transactionId: 't-asha', transaction: expense });

      setOutboxOwner('user_ravi');
      expect(pendingCount()).toBe(0);
      expect(listWrites()).toEqual([]);
      expect(overlayPendingTransactions([])).toEqual([]);
      const ravi = handlers();
      await flushOutbox(ravi);
      expect(ravi.add).not.toHaveBeenCalled();

      setOutboxOwner('user_asha');
      expect(pendingCount()).toBe(1);
      const asha = handlers();
      await flushOutbox(asha);
      expect(asha.add).toHaveBeenCalledTimes(1);
      expect(pendingCount()).toBe(0);
    });

    it('keeps nothing new and sends nothing while signed out', async () => {
      resetOutboxForTests(null);
      expect(enqueueWrite({ kind: 'delete', transactionId: 't1' }).persisted).toBe(false);
      const none = handlers();
      await flushOutbox(none);
      expect(none.delete).not.toHaveBeenCalled();
    });

    it('stops syncing if the account changes part way through', async () => {
      resetOutboxForTests('user_asha');
      enqueueWrite({ kind: 'delete', transactionId: 't1' });
      enqueueWrite({ kind: 'delete', transactionId: 't2' });
      const asha = handlers();
      asha.delete.mockImplementationOnce(async () => {
        setOutboxOwner('user_ravi');
      });
      await flushOutbox(asha);
      expect(asha.delete).toHaveBeenCalledTimes(1);
      setOutboxOwner('user_asha');
      expect(listWrites()).toEqual([{ kind: 'delete', transactionId: 't2' }]);
    });

    it('hands changes saved before this update to the first account, once', () => {
      resetOutboxForTests(null);
      localStorage.removeItem('kb-outbox-owned-v2');
      localStorage.setItem('kb-outbox-v1', JSON.stringify([{ kind: 'delete', transactionId: 'old', id: 'x', at: 1 }]));
      setOutboxOwner('user_asha');
      expect(pendingCount()).toBe(1);
      setOutboxOwner('user_ravi');
      expect(pendingCount()).toBe(0);
    });
  });
});
