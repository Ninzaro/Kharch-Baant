import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TransactionItem from './TransactionItem';
import TransactionDetailModal from './TransactionDetailModal';
import { Person, Transaction } from '../types';

// Edit history fetches from the server and has its own tests.
vi.mock('./TransactionHistory', () => ({ default: () => null }));
vi.mock('./ExpenseComments', () => ({ default: () => null }));

const people: Person[] = [
    { id: 'a', name: 'Saatvik Tiwari', avatarUrl: '' },
    { id: 'b', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'c', name: 'Love Dewangan', avatarUrl: '' },
];
const peopleMap = new Map(people.map((p) => [p.id, p]));

const settlement: Transaction = {
    id: 's1',
    groupId: 'g',
    description: 'Settlement: Saatvik Tiwari → Ninad Sapre',
    amount: 1031,
    paidById: 'a',
    split: { mode: 'unequal', participants: [{ personId: 'a', value: 0 }, { personId: 'b', value: 1031 }] },
    date: '2026-12-11',
    tag: 'Other',
    type: 'settlement',
};

const expense: Transaction = {
    id: 'e1',
    groupId: 'g',
    description: 'Food at Sarhi trail',
    amount: 300,
    paidById: 'b',
    split: { mode: 'equal', participants: ['a', 'b', 'c'].map((personId) => ({ personId, value: 1 })) },
    date: '2026-11-22',
    tag: 'Food',
    type: 'expense',
};

describe('TransactionItem', () => {
    it('shows both full names of a settlement and opens details when the row is tapped', () => {
        const onViewDetails = vi.fn();
        render(
            <TransactionItem
                transaction={settlement}
                peopleMap={peopleMap}
                currentUserId="b"
                currency="INR"
                onEdit={vi.fn()}
                onDelete={vi.fn()}
                onViewDetails={onViewDetails}
            />,
        );
        const row = screen.getByRole('button', { name: 'Open settlement' });
        expect(row.textContent).toContain('Saatvik Tiwari paid Ninad Sapre');
        fireEvent.click(row);
        expect(onViewDetails).toHaveBeenCalledWith(settlement);
    });
});

describe('TransactionDetailModal', () => {
    it('shows who a settlement went to and leaves out split details', () => {
        render(<TransactionDetailModal transaction={settlement} groupMembers={people} paymentSources={[]} onClose={vi.fn()} />);
        expect(screen.getByText('From')).toBeTruthy();
        expect(screen.getByText('To')).toBeTruthy();
        expect(screen.getByText('Ninad Sapre')).toBeTruthy();
        expect(screen.queryByText(/Split/)).toBeNull();
    });

    it("lists each person's share of an expense", () => {
        render(<TransactionDetailModal transaction={expense} groupMembers={people} paymentSources={[]} onClose={vi.fn()} />);
        expect(screen.getByText('Split equally between 3')).toBeTruthy();
        expect(screen.getAllByText('₹100.00')).toHaveLength(3);
    });
});
