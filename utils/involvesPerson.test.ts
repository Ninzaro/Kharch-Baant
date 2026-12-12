import { describe, expect, it } from 'vitest';
import { involvesPerson } from './involvesPerson';
import { Transaction } from '../types';

const t: Transaction = {
    id: '1',
    groupId: 'g',
    description: 'Cab',
    amount: 300,
    paidById: 'a',
    split: { mode: 'unequal', participants: [{ personId: 'b', value: 300 }, { personId: 'c', value: 0 }] },
    date: '2026-12-01',
    tag: 'Travel' as Transaction['tag'],
    type: 'expense',
};

describe('involvesPerson', () => {
    it('counts whoever paid', () => expect(involvesPerson(t, 'a')).toBe(true));
    it('counts someone with a share', () => expect(involvesPerson(t, 'b')).toBe(true));
    it('leaves out someone listed with no share', () => expect(involvesPerson(t, 'c')).toBe(false));
    it('leaves out someone not in it at all', () => expect(involvesPerson(t, 'd')).toBe(false));
    it('counts one of several payers', () =>
        expect(involvesPerson({ ...t, payers: [{ personId: 'a', amount: 100 }, { personId: 'd', amount: 200 }] }, 'd')).toBe(true));
});
