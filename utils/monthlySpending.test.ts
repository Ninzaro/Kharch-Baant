import { describe, expect, it } from 'vitest';
import { monthlySpending, monthLabel } from './monthlySpending';
import { Transaction } from '../types';

const tx = (id: string, date: string, amount: number, type: Transaction['type'] = 'expense'): Transaction => ({
    id,
    groupId: 'g',
    description: id,
    amount,
    paidById: 'a',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 0 }] },
    date,
    tag: 'Food',
    type,
});

describe('monthlySpending', () => {
    it('adds expenses per month, oldest first, and leaves out settlements', () => {
        const rows = monthlySpending([
            tx('a', '2026-12-02', 300),
            tx('b', '2026-11-20', 100.1),
            tx('c', '2026-11-03', 200.2),
            tx('s', '2026-12-05', 999, 'settlement'),
        ]);
        expect(rows).toEqual([
            { month: '2026-11', total: 300.3, count: 2 },
            { month: '2026-12', total: 300, count: 1 },
        ]);
    });

    it('labels a month for people', () => {
        expect(monthLabel('2026-11')).toMatch(/Nov/);
        expect(monthLabel('2026-11')).toMatch(/2026/);
    });
});
