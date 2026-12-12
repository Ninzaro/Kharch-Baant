import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import TransactionFormModal from './TransactionFormModal';
import { Person, Transaction } from '../types';

vi.mock('../services/tagClassifier', () => ({ classifyDescription: vi.fn(async () => null) }));

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];

const rent: Transaction = {
    id: 'r1',
    groupId: 'g',
    description: 'Rent',
    amount: 20000,
    paidById: 'a',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 1 }, { personId: 'b', value: 1 }] },
    date: '2026-12-01',
    tag: 'Housing',
    type: 'expense',
};

const renderForm = (props: Partial<React.ComponentProps<typeof TransactionFormModal>> = {}) => {
    const onSave = vi.fn();
    render(
        <TransactionFormModal
            isOpen
            onClose={vi.fn()}
            onSave={onSave}
            transaction={null}
            people={people}
            currentUserId="a"
            paymentSources={[]}
            onAddNewPaymentSource={vi.fn()}
            enableCuteIcons={false}
            currency="INR"
            {...props}
        />,
    );
    return onSave;
};

describe('Repeat on a new expense', () => {
    it('sends the chosen repeat with the new expense', async () => {
        const onSave = renderForm({ template: rent });
        fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'monthly' } });
        expect(screen.getByText(/Added again on/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(onSave).toHaveBeenCalled());
        expect(onSave.mock.calls[0][2]).toBe('monthly');
    });

    it('sends no repeat when left as is', async () => {
        const onSave = renderForm({ template: rent });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        await waitFor(() => expect(onSave).toHaveBeenCalled());
        expect(onSave.mock.calls[0][2]).toBeUndefined();
    });

    it('is not offered when editing', () => {
        renderForm({ transaction: rent });
        expect(screen.queryByLabelText('Repeat')).toBeNull();
    });
});
