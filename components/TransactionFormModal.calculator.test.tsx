import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import TransactionFormModal from './TransactionFormModal';
import { Person } from '../types';

vi.mock('../services/tagClassifier', () => ({ classifyDescription: vi.fn(async () => null) }));

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];

const renderForm = () =>
    render(
        <TransactionFormModal
            isOpen
            onClose={vi.fn()}
            onSave={vi.fn()}
            transaction={null}
            people={people}
            currentUserId="a"
            paymentSources={[]}
            onAddNewPaymentSource={vi.fn()}
            enableCuteIcons={false}
            currency="INR"
        />,
    );

describe('amount calculator', () => {
    it('shows the total of a typed sum and keeps it when the box loses focus', () => {
        renderForm();
        const box = screen.getByLabelText('Amount') as HTMLInputElement;
        fireEvent.change(box, { target: { value: '450+230' } });
        expect(screen.getByText(/=\s*₹\s*680/)).toBeTruthy();
        fireEvent.blur(box);
        expect(box.value).toBe('680');
    });

    it('adds an operator from the calculator buttons', () => {
        renderForm();
        const box = screen.getByLabelText('Amount') as HTMLInputElement;
        fireEvent.change(box, { target: { value: '1200' } });
        fireEvent.click(screen.getByRole('button', { name: 'Divide' }));
        expect(box.value).toBe('1200÷');
        fireEvent.change(box, { target: { value: '1200÷3' } });
        expect(screen.getByText(/=\s*₹\s*400/)).toBeTruthy();
    });

    it('still flags more than 2 decimal places on a plain number', () => {
        renderForm();
        fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '99.999' } });
        expect(screen.getByText('Use no more than 2 decimal places.')).toBeTruthy();
    });
});
