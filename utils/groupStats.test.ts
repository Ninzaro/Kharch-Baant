import { describe, expect, it } from 'vitest';
import { Tag, Transaction } from '../types';
import { computeGroupStats } from './groupStats';

let seq = 0;
function expense(
    amount: number,
    paidById: string,
    participants: string[],
    opts: { tag?: Tag; date?: string; createdBy?: string; createdAt?: string; description?: string } = {},
): Transaction {
    seq += 1;
    return {
        id: `t${seq}`,
        groupId: 'g',
        description: opts.description ?? `expense ${seq}`,
        amount,
        paidById,
        split: { mode: 'equal', participants: participants.map((personId) => ({ personId, value: 1 })) },
        date: opts.date ?? '2026-12-01',
        tag: opts.tag ?? 'Food',
        type: 'expense',
        createdBy: opts.createdBy,
        createdAt: opts.createdAt,
    };
}

function settlement(amount: number, from: string, to: string): Transaction {
    seq += 1;
    return {
        id: `s${seq}`,
        groupId: 'g',
        description: 'Settle up',
        amount,
        paidById: from,
        split: { mode: 'unequal', participants: [{ personId: to, value: amount }] },
        date: '2026-12-05',
        tag: 'Other',
        type: 'settlement',
    };
}

const ABC = ['a', 'b', 'c'];

describe('computeGroupStats', () => {
    it('sums only expenses and finds top category, biggest bill and busiest day', () => {
        const stats = computeGroupStats(
            [
                expense(300, 'a', ABC, { tag: 'Food', date: '2026-12-01' }),
                expense(900, 'b', ABC, { tag: 'Travel', date: '2026-12-02', description: 'Cab' }),
                expense(150, 'c', ABC, { tag: 'Food', date: '2026-12-03' }),
                settlement(200, 'c', 'b'),
            ],
            ABC,
        );
        expect(stats.expenseCount).toBe(3);
        expect(stats.totalSpent).toBe(1350);
        expect(stats.perHead).toBe(450);
        expect(stats.dailyAverage).toBe(450); // 3 days
        expect(stats.topCategory).toEqual({ tag: 'Travel', amount: 900, percent: 67 });
        expect(stats.biggestExpense).toEqual({ description: 'Cab', amount: 900, paidById: 'b' });
        expect(stats.busiestDay).toEqual({ date: '2026-12-02', amount: 900 });
        expect(stats.members.find((m) => m.personId === 'a')).toEqual({ personId: 'a', paid: 300, share: 450, expenseCount: 3 });
    });

    it('keeps paisa exact when shares do not divide evenly', () => {
        const stats = computeGroupStats([expense(100, 'a', ABC)], ABC);
        const total = stats.members.reduce((s, m) => s + Math.round(m.share * 100), 0);
        expect(total).toBe(10000);
    });

    it('gives no titles until there are 5 expenses and 3 active members', () => {
        const four = [1, 2, 3, 4].map(() => expense(100, 'a', ABC));
        expect(computeGroupStats(four, ABC).titles).toEqual([]);

        const twoPeople = [1, 2, 3, 4, 5].map(() => expense(100, 'a', ['a', 'b']));
        expect(computeGroupStats(twoPeople, ABC).titles).toEqual([]);
    });

    it('gives each active member exactly one title and none to inactive members', () => {
        const members = ['a', 'b', 'c', 'd', 'idle'];
        const stats = computeGroupStats(
            [
                expense(1000, 'a', ['a', 'b', 'c', 'd']),
                expense(400, 'a', ['a', 'b']),
                expense(300, 'b', ['a', 'b', 'c']),
                expense(200, 'c', ['a', 'c', 'd']),
                expense(100, 'd', ['a', 'b', 'c', 'd']),
            ],
            members,
        );
        const ids = stats.titles.map((t) => t.personId);
        expect(ids.sort()).toEqual(['a', 'b', 'c', 'd']);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('awards the core titles from shares, payments, authorship and settlements', () => {
        const people = ['big', 'payer', 'light', 'logger', 'settler'];
        const all = people;
        const stats = computeGroupStats(
            [
                expense(5000, 'payer', ['big', 'payer'], { tag: 'Housing' }),
                expense(500, 'big', all, { createdBy: 'logger', tag: 'Housing' }),
                expense(500, 'big', all, { createdBy: 'logger', tag: 'Housing' }),
                expense(500, 'logger', ['big', 'light', 'logger', 'settler'], { createdBy: 'logger', tag: 'Housing' }),
                expense(400, 'settler', ['big', 'logger', 'settler', 'light'], { tag: 'Housing' }),
                settlement(100, 'settler', 'payer'),
            ],
            people,
        );
        const titleOf = (id: string) => stats.titles.find((t) => t.personId === id)?.titleId;
        expect(titleOf('big')).toBe('main_character');
        expect(titleOf('payer')).toBe('group_atm');
        expect(titleOf('light')).toBe('saver');
        expect(titleOf('logger')).toBe('hisaab_master');
        expect(titleOf('settler')).toBe('settle_speedster');
    });

    it('gives category titles only when the category is a big part of their share', () => {
        const people = ['a', 'b', 'c', 'eater'];
        const stats = computeGroupStats(
            [
                expense(4000, 'a', ['a', 'b', 'c'], { tag: 'Housing' }),
                expense(3000, 'b', ['a', 'b', 'c'], { tag: 'Housing' }),
                expense(1000, 'c', ['a', 'b', 'c'], { tag: 'Housing' }),
                expense(600, 'eater', ['eater', 'a'], { tag: 'Food' }),
                expense(100, 'eater', ['eater', 'b'], { tag: 'Housing' }),
            ],
            people,
        );
        const eater = stats.titles.find((t) => t.personId === 'eater');
        expect(eater?.titleId).toBe('foodie');
        // 'a' ate too, but Food is a small part of their share.
        expect(stats.titles.filter((t) => t.titleId === 'foodie')).toHaveLength(1);
    });

    it('counts expenses added late at night for Night Owl', () => {
        const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'owl'];
        const late = new Date(2026, 11, 1, 23, 30).toISOString();
        const noon = new Date(2026, 11, 1, 12, 0).toISOString();
        const txns = [
            expense(700, 'a', ['a', 'b'], { tag: 'Housing' }),
            expense(600, 'b', ['b', 'c'], { tag: 'Housing' }),
            expense(500, 'c', ['c', 'd'], { tag: 'Housing' }),
            expense(400, 'd', ['d', 'e', 'f', 'g'], { tag: 'Housing', createdBy: 'e', createdAt: noon }),
            expense(30, 'f', ['f', 'owl'], { tag: 'Housing', createdBy: 'owl', createdAt: late }),
        ];
        const stats = computeGroupStats(txns, people);
        expect(stats.titles.find((t) => t.personId === 'owl')?.titleId).toBe('night_owl');
        expect(stats.titles.find((t) => t.personId === 'g')?.titleId).toBe('team_player');
    });

    it('handles a group with no expenses', () => {
        const stats = computeGroupStats([], ABC);
        expect(stats.totalSpent).toBe(0);
        expect(stats.topCategory).toBeNull();
        expect(stats.biggestExpense).toBeNull();
        expect(stats.busiestDay).toBeNull();
        expect(stats.titles).toEqual([]);
    });
});
