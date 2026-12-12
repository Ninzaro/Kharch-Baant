import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import MonthlySpending from './MonthlySpending';
import { Transaction } from '../types';

const tx = (id: string, date: string, amount: number): Transaction => ({
    id,
    groupId: 'g',
    description: id,
    amount,
    paidById: 'a',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 0 }] },
    date,
    tag: 'Food',
    type: 'expense',
});

const fmt = (n: number) => `₹${n}`;

describe('MonthlySpending', () => {
    it('lists each month with its total', () => {
        render(<MonthlySpending transactions={[tx('a', '2026-11-03', 200), tx('b', '2026-12-02', 300)]} formatAmount={fmt} />);
        expect(screen.getByText('Month by month')).toBeTruthy();
        expect(screen.getByText(/₹200 · 1 expense/)).toBeTruthy();
        expect(screen.getByText(/₹300 · 1 expense/)).toBeTruthy();
    });

    it('stays hidden for a group within one month', () => {
        render(<MonthlySpending transactions={[tx('a', '2026-12-03', 200), tx('b', '2026-12-09', 50)]} formatAmount={fmt} />);
        expect(screen.queryByText('Month by month')).toBeNull();
    });
});
