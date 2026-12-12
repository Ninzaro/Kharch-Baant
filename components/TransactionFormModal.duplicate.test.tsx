import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TransactionFormModal from './TransactionFormModal';
import TransactionDetailModal from './TransactionDetailModal';
import { Person, Transaction } from '../types';

vi.mock('../services/tagClassifier', () => ({ classifyDescription: vi.fn(async () => null) }));
// Edit history fetches from the server and has its own tests.
vi.mock('./TransactionHistory', () => ({ default: () => null }));
vi.mock('./ExpenseComments', () => ({ default: () => null }));

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];

const chai: Transaction = {
    id: 'e1',
    groupId: 'g',
    description: 'Morning chai',
    amount: 60,
    paidById: 'b',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 0 }, { personId: 'b', value: 0 }] },
    date: '2026-11-02',
    tag: 'Food',
    type: 'expense',
};

describe('Add again', () => {
    it('prefills a new expense from an old one, dated today', () => {
        render(
            <TransactionFormModal
                isOpen
                onClose={vi.fn()}
                onSave={vi.fn()}
                transaction={null}
                template={chai}
                people={people}
                currentUserId="a"
                paymentSources={[]}
                onAddNewPaymentSource={vi.fn()}
                enableCuteIcons={false}
                currency="INR"
            />,
        );
        expect((screen.getByLabelText('Amount') as HTMLInputElement).value).toBe('60');
        expect(screen.getByDisplayValue('Morning chai')).toBeTruthy();
        expect(screen.queryByText('Nov 2')).toBeNull();
    });

    it('offers Add again on an expense but not on a settlement', () => {
        const onDuplicate = vi.fn();
        const { rerender } = render(
            <TransactionDetailModal transaction={chai} groupMembers={people} paymentSources={[]} onClose={vi.fn()} onDuplicate={onDuplicate} />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Add again' }));
        expect(onDuplicate).toHaveBeenCalledWith(chai);

        rerender(
            <TransactionDetailModal
                transaction={{ ...chai, type: 'settlement' }}
                groupMembers={people}
                paymentSources={[]}
                onClose={vi.fn()}
                onDuplicate={onDuplicate}
            />,
        );
        expect(screen.queryByRole('button', { name: 'Add again' })).toBeNull();
    });
});
