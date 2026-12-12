import { describe, expect, it } from 'vitest';
import { groupSpreadsheetCsv, spreadsheetFileName } from './groupSpreadsheet';
import { Person, Transaction } from '../types';

const people: Person[] = [
    { id: 'a', name: 'Ninad Sapre', avatarUrl: '' },
    { id: 'b', name: 'Love Dewangan', avatarUrl: '' },
];

const base = {
    groupId: 'g',
    paidById: 'a',
    split: { mode: 'equal' as const, participants: [{ personId: 'a', value: 0 }, { personId: 'b', value: 0 }] },
    tag: 'Food' as Transaction['tag'],
    type: 'expense' as const,
};

describe('groupSpreadsheetCsv', () => {
    it('writes a header and one row per transaction, oldest first, with each share', () => {
        const csv = groupSpreadsheetCsv(
            [
                { ...base, id: '2', description: 'Cab', amount: 300, date: '2026-12-02' },
                { ...base, id: '1', description: 'Dinner, drinks', amount: 1000, date: '2026-12-01' },
            ],
            people,
            ['a', 'b'],
        );
        const lines = csv.trim().split('\r\n');
        expect(lines[0]).toBe('Date,Description,Category,Type,Amount,Paid by,Ninad Sapre share,Love Dewangan share');
        expect(lines[1]).toBe('2026-12-01,"Dinner, drinks",Food,Expense,1000,Ninad Sapre,500,500');
        expect(lines[2]).toBe('2026-12-02,Cab,Food,Expense,300,Ninad Sapre,150,150');
    });

    it('stops text from running as a spreadsheet formula', () => {
        const csv = groupSpreadsheetCsv([{ ...base, id: '1', description: '=HYPERLINK("x")', amount: 10, date: '2026-12-01' }], people, ['a', 'b']);
        expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    });
});

describe('spreadsheetFileName', () => {
    it('makes a safe file name from the group name', () => {
        expect(spreadsheetFileName('Goa Trip 2026!')).toBe('goa-trip-2026-expenses.csv');
        expect(spreadsheetFileName('  ')).toBe('group-expenses.csv');
    });
});
