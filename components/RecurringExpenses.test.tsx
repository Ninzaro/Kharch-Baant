import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RecurringExpenses from './RecurringExpenses';
import type { RecurringExpense } from '../types';

const stop = vi.fn(async (_id: string) => undefined);
let series: RecurringExpense[] = [];

vi.mock('../services/apiService', () => ({
    getRecurringExpenses: vi.fn(async () => series),
    stopRecurringExpense: (id: string) => stop(id),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const rent: RecurringExpense = {
    id: 's1',
    groupId: 'g',
    createdBy: 'a',
    description: 'Rent',
    amount: 20000,
    paidById: 'a',
    frequency: 'monthly',
    startDate: '2026-12-01',
    nextDate: '2027-01-01',
    active: true,
};

const renderList = (currentUserId: string, groupOwnerId = 'owner') =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <RecurringExpenses groupId="g" currency="INR" currentUserId={currentUserId} groupOwnerId={groupOwnerId} />
        </QueryClientProvider>,
    );

describe('RecurringExpenses', () => {
    beforeEach(() => {
        stop.mockClear();
        series = [rent, { ...rent, id: 's2', description: 'Old gym', active: false }];
    });

    it('lists running series only, with when the next one comes', async () => {
        renderList('a');
        expect(await screen.findByText(/Rent/)).toBeTruthy();
        expect(screen.getByText(/every month, next on 1 Jan/)).toBeTruthy();
        expect(screen.queryByText(/Old gym/)).toBeNull();
    });

    it('lets whoever set it up stop it', async () => {
        renderList('a');
        fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
        await waitFor(() => expect(stop).toHaveBeenCalledWith('s1'));
    });

    it('hides Stop from other members, but not from the group owner', async () => {
        const { unmount } = renderList('b');
        await screen.findByText(/Rent/);
        expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
        unmount();
        renderList('owner', 'owner');
        expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy();
    });

    it('shows nothing when no series is running', async () => {
        series = [];
        const { container } = renderList('a');
        await waitFor(() => expect(container.textContent).toBe(''));
    });
});
