import React from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GroupStatsPanel from './GroupStatsPanel';
import { Person, Transaction } from '../types';

const people: Person[] = ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() + ' Person', avatarUrl: '' }));
const ids = people.map((p) => p.id);

function expense(n: number, amount: number, paidById: string, participants: string[]): Transaction {
    return {
        id: `t${n}`,
        groupId: 'g',
        description: `Dinner ${n}`,
        amount,
        paidById,
        split: { mode: 'equal', participants: participants.map((personId) => ({ personId, value: 1 })) },
        date: '2026-12-01',
        tag: 'Food',
        type: 'expense',
    };
}

describe('GroupStatsPanel', () => {
    beforeEach(() => localStorage.clear());

    it('renders nothing when the group has no expenses', () => {
        const { container } = render(<GroupStatsPanel transactions={[]} people={people} memberIds={ids} currency="INR" />);
        expect(container).toBeEmptyDOMElement();
    });

    it('shows highlights and explains when titles unlock', () => {
        render(<GroupStatsPanel transactions={[expense(1, 300, 'a', ids)]} people={people} memberIds={ids} currency="INR" />);
        expect(screen.getByText('Food ate 100%')).toBeInTheDocument();
        expect(screen.getByText(/titles unlock at 5 expenses/)).toBeInTheDocument();
    });

    it('switches to roast names and remembers the choice', () => {
        const txns = [
            expense(1, 900, 'a', ids),
            expense(2, 300, 'b', ['a', 'b']),
            expense(3, 300, 'a', ids),
            expense(4, 300, 'c', ids),
            expense(5, 300, 'a', ids),
        ];
        render(<GroupStatsPanel transactions={txns} people={people} memberIds={ids} currency="INR" />);
        expect(screen.getByText(/Main Character/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Roast mode off/ }));
        expect(screen.getByText(/Kharcha King/)).toBeInTheDocument();
        expect(localStorage.getItem('kb.roastMode')).toBe('on');
    });
});
