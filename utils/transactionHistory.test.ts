import { describe, expect, it } from 'vitest';
import { describeChange } from './transactionHistory';
import type { TransactionChange } from '../types';

const names: Record<string, string> = { a: 'Ajay', b: 'Ninad', c: 'Love' };
const options = {
    nameOf: (id: string) => names[id] ?? 'Someone',
    formatAmount: (n: number) => `₹${n.toFixed(2)}`,
    current: { split: { mode: 'equal' as const, participants: [{ personId: 'a', value: 1 }, { personId: 'b', value: 1 }] } },
};

const change = (oldValues: Record<string, unknown>, newValues: Record<string, unknown>): TransactionChange => ({
    id: 'h1',
    transactionId: 't1',
    changedAt: '2026-12-11T10:00:00Z',
    oldValues,
    newValues,
});

describe('describeChange', () => {
    it('describes amount, payer, category and note changes in plain words', () => {
        const lines = describeChange(
            change(
                { amount: 500, paid_by_id: 'a', tag: 'Food', comment: null },
                { amount: 600, paid_by_id: 'b', tag: 'Travel', comment: 'cab too' },
            ),
            options,
        );
        expect(lines).toEqual([
            'Amount: ₹500.00 → ₹600.00',
            'Paid by: Ajay → Ninad',
            'Category: Food → Travel',
            'Note: none → "cab too"',
        ]);
    });

    it('describes a split change using the current split for the untouched part', () => {
        const lines = describeChange(
            change(
                { split_participants: [{ personId: 'a', value: 1 }, { personId: 'b', value: 1 }, { personId: 'c', value: 1 }] },
                { split_participants: [{ personId: 'a', value: 1 }, { personId: 'b', value: 1 }] },
            ),
            options,
        );
        expect(lines).toEqual(['Split: equally between Ajay, Ninad, Love → equally between Ajay, Ninad']);
    });

    it('says shares changed when only the share values moved', () => {
        const lines = describeChange(
            change(
                { split_participants: [{ personId: 'a', value: 100 }, { personId: 'b', value: 200 }] },
                { split_participants: [{ personId: 'a', value: 150 }, { personId: 'b', value: 150 }] },
            ),
            options,
        );
        expect(lines).toEqual(['Split shares changed']);
    });

    it('formats dates', () => {
        const lines = describeChange(change({ date: '2026-11-22' }, { date: '2026-11-23' }), options);
        expect(lines).toEqual(['Date: 22 Nov 2026 → 23 Nov 2026']);
    });
});
