import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MemberBalances from './MemberBalances';
import { Person, Transaction } from '../types';

const people: Person[] = [
  { id: 'A', name: 'Asha', avatarUrl: '' },
  { id: 'B', name: 'Bala', avatarUrl: '' },
  { id: 'C', name: 'Chitra', avatarUrl: '' },
  { id: 'D', name: 'Dev', avatarUrl: '' },
];

function expense(id: string, payerId: string): Transaction {
  return {
    id,
    groupId: 'g1',
    description: id,
    amount: 100,
    paidById: payerId,
    payers: [{ personId: payerId, amount: 100 }],
    date: '2026-01-01',
    type: 'expense',
    tag: 'Food',
    split: {
      mode: 'equal',
      participants: people.map((person) => ({ personId: person.id, value: 1 })),
    },
  };
}

describe('MemberBalances suggested payments', () => {
  afterEach(() => cleanup());

  it('lists simplified payments when two people are owed and two owe', () => {
    render(
      <MemberBalances
        transactions={[expense('a', 'A'), expense('b', 'B')]}
        people={people}
        currency="INR"
        currentUserId="A"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show payments for Asha' }));
    const detail = screen.getByRole('button', { name: 'Hide payments for Asha' }).closest('li')?.textContent ?? '';
    expect(detail).toContain('Chitra');
    expect(detail).toContain('Asha');
    expect(detail).toContain('₹50.00');
    expect(screen.queryByText('Suggested payments')).toBeNull();
  });

  it('says nothing to settle when balances are zero', () => {
    render(
      <MemberBalances
        transactions={[]}
        people={people}
        currency="INR"
        currentUserId="A"
      />,
    );
    expect(screen.queryByRole('button', { name: /payments for/ })).toBeNull();
  });
});

describe('MemberBalances WhatsApp reminders', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lets the person owed send a WhatsApp reminder to whoever owes them', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(
      <MemberBalances
        transactions={[expense('a', 'A')]}
        people={people}
        currency="INR"
        currentUserId="A"
        groupName="Goa trip"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show payments for Asha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remind Bala on WhatsApp' }));

    const url = String(open.mock.calls[0][0]);
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(url.slice('https://wa.me/?text='.length));
    expect(text).toContain('Hi Bala');
    expect(text).toContain('₹25.00');
    expect(text).toContain('Goa trip');
  });

  it('does not offer a reminder to someone who owes another member', () => {
    render(
      <MemberBalances
        transactions={[expense('a', 'A')]}
        people={people}
        currency="INR"
        currentUserId="B"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Show payments for Asha' }));
    expect(screen.queryByRole('button', { name: /Remind .* on WhatsApp/ })).toBeNull();
  });

  it('shares every payment on WhatsApp for the group chat', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(
      <MemberBalances
        transactions={[expense('a', 'A')]}
        people={people}
        currency="INR"
        currentUserId="A"
        groupName="Goa trip"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Share on WhatsApp' }));
    const text = decodeURIComponent(String(open.mock.calls[0][0]).slice('https://wa.me/?text='.length));
    expect(text).toContain('Who pays whom in Goa trip:');
    expect(text).toContain('Bala pays Asha ₹25.00');
    expect(text).toContain('Dev pays Asha ₹25.00');
  });
});
