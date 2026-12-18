import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TransactionList, { TRANSACTION_PAGE_SIZE } from './TransactionList';
import { Transaction } from '../types';

// Each row is drawn by TransactionItem, which has its own tests.
vi.mock('./TransactionItem', () => ({
    default: ({ transaction }: { transaction: Transaction }) => <div data-testid="row">{transaction.description}</div>,
}));

const make = (n: number): Transaction[] =>
    Array.from({ length: n }, (_, i) => ({
        id: `t${i}`,
        groupId: 'g',
        description: `Expense ${i}`,
        amount: 10,
        paidById: 'a',
        split: { mode: 'equal', participants: [{ personId: 'a', value: 1 }] },
        date: '2026-12-01',
        tag: 'Food',
        type: 'expense',
    }));

const renderList = (transactions: Transaction[]) =>
    render(
        <TransactionList
            transactions={transactions}
            people={[{ id: 'a', name: 'A', avatarUrl: '' }]}
            currentUserId="a"
            currency="INR"
            onEdit={() => {}}
            onDelete={() => {}}
            onViewDetails={() => {}}
        />,
    );

describe('TransactionList paging', () => {
    it('shows every row and no button when the list is short', () => {
        renderList(make(3));
        expect(screen.getAllByTestId('row')).toHaveLength(3);
        expect(screen.queryByRole('button', { name: /show more/i })).toBeNull();
    });

    it('shows the first page, then the next one on Show more', () => {
        renderList(make(TRANSACTION_PAGE_SIZE + 20));
        expect(screen.getAllByTestId('row')).toHaveLength(TRANSACTION_PAGE_SIZE);
        fireEvent.click(screen.getByRole('button', { name: 'Show more (20 older)' }));
        expect(screen.getAllByTestId('row')).toHaveLength(TRANSACTION_PAGE_SIZE + 20);
        expect(screen.queryByRole('button', { name: /show more/i })).toBeNull();
    });
});
