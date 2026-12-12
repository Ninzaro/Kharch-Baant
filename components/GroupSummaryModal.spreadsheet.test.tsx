import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GroupSummaryModal from './GroupSummaryModal';
import { Person, Transaction } from '../types';

vi.mock('html2canvas', () => ({ default: vi.fn() }));

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];
const dinner: Transaction = {
    id: '1',
    groupId: 'g',
    description: 'Dinner',
    amount: 1000,
    paidById: 'a',
    split: { mode: 'equal', participants: [{ personId: 'a', value: 0 }, { personId: 'b', value: 0 }] },
    date: '2026-12-01',
    tag: 'Food',
    type: 'expense',
};

afterEach(() => vi.restoreAllMocks());

describe('Spreadsheet download', () => {
    it('downloads the group as a CSV file named after the group', () => {
        const createUrl = vi.fn(() => 'blob:x');
        Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
            expect(this.download).toBe('goa-trip-expenses.csv');
        });
        render(
            <GroupSummaryModal isOpen onClose={vi.fn()} groupName="Goa Trip" transactions={[dinner]} people={people} memberIds={['a', 'b']} currency="INR" />,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Spreadsheet' }));
        expect(createUrl).toHaveBeenCalledTimes(1);
        expect(click).toHaveBeenCalledTimes(1);
    });
});
