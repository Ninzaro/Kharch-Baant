import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExpenseComments from './ExpenseComments';
import type { ExpenseComment, Person } from '../types';

const add = vi.fn(async (_tx: string, _body: string) => undefined);
const remove = vi.fn(async (_id: string) => undefined);
let comments: ExpenseComment[] = [];

vi.mock('../services/apiService', () => ({
    getExpenseComments: vi.fn(async () => comments),
    addExpenseComment: (tx: string, body: string) => add(tx, body),
    deleteExpenseComment: (id: string) => remove(id),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const people: Person[] = [
    { id: 'a', name: 'Asha', avatarUrl: '' } as Person,
    { id: 'b', name: 'Bilal', avatarUrl: '' } as Person,
];

const renderComments = (currentUserId: string, groupOwnerId = 'owner') =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <ExpenseComments transactionId="t1" groupMembers={people} currentUserId={currentUserId} groupOwnerId={groupOwnerId} />
        </QueryClientProvider>,
    );

describe('ExpenseComments', () => {
    beforeEach(() => {
        add.mockClear();
        remove.mockClear();
        comments = [
            { id: 'c1', transactionId: 't1', authorId: 'a', body: 'Was this with tip?', createdAt: '2026-12-12T10:00:00Z' },
            { id: 'c2', transactionId: 't1', authorId: 'b', body: 'Yes, 10%', createdAt: '2026-12-12T10:05:00Z' },
        ];
    });

    it('shows comments with names and lets you remove only your own', async () => {
        renderComments('b');
        expect(await screen.findByText('Was this with tip?')).toBeTruthy();
        expect(screen.getByText('Asha')).toBeTruthy();
        expect(screen.getByText('You')).toBeTruthy();
        const buttons = screen.getAllByRole('button', { name: 'Remove' });
        expect(buttons).toHaveLength(1);
        fireEvent.click(buttons[0]);
        await waitFor(() => expect(remove).toHaveBeenCalledWith('c2'));
    });

    it('lets the group owner remove any comment', async () => {
        renderComments('owner');
        await screen.findByText('Yes, 10%');
        expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(2);
    });

    it('posts a comment and clears the box', async () => {
        comments = [];
        renderComments('a');
        expect(await screen.findByText('No comments yet.')).toBeTruthy();
        const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
        expect(send.disabled).toBe(true);
        const box = screen.getByLabelText('Add a comment') as HTMLTextAreaElement;
        fireEvent.change(box, { target: { value: 'Paid in cash' } });
        fireEvent.click(send);
        await waitFor(() => expect(add).toHaveBeenCalledWith('t1', 'Paid in cash'));
        await waitFor(() => expect(box.value).toBe(''));
    });
});
