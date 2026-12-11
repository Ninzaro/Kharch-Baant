import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TransactionHistory from './TransactionHistory';
import { Person, Transaction } from '../types';

vi.mock('../services/apiService', () => ({
    getTransactionHistory: vi.fn(async () => [
        {
            id: 'h1',
            transactionId: 't1',
            changedBy: 'b',
            changedAt: '2026-12-11T09:30:00Z',
            oldValues: { amount: 500 },
            newValues: { amount: 600 },
        },
    ]),
}));

const people: Person[] = [
    { id: 'a', name: 'Ajay', avatarUrl: '' },
    { id: 'b', name: 'Ninad', avatarUrl: '' },
];

const tx: Transaction = {
    id: 't1',
    groupId: 'g',
    description: 'Camera',
    amount: 600,
    paidById: 'a',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 1 }, { personId: 'b', value: 1 }] },
    date: '2026-11-22',
    tag: 'Other',
    type: 'expense',
    createdBy: 'a',
    createdAt: '2026-11-22T08:00:00Z',
};

describe('TransactionHistory', () => {
    it('shows who added it and each edit in plain words', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        render(
            <QueryClientProvider client={client}>
                <TransactionHistory transaction={tx} groupMembers={people} formatAmount={(n) => `₹${n.toFixed(2)}`} />
            </QueryClientProvider>,
        );
        expect(await screen.findByText('Amount: ₹500.00 → ₹600.00')).toBeTruthy();
        expect(screen.getByText('Ninad')).toBeTruthy();
        expect(screen.getByText('Ajay')).toBeTruthy();
        expect(screen.getByText(/added it/)).toBeTruthy();
    });
});
