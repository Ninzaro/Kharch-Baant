import { Tag, Transaction } from '../types';
import { calculateShares } from './calculations';
import { toMinorUnits } from './money';

/** Titles need this much activity so one or two expenses never label anyone. */
export const MIN_EXPENSES_FOR_TITLES = 5;
export const MIN_MEMBERS_FOR_TITLES = 3;

export type TitleId =
    | 'main_character'
    | 'group_atm'
    | 'saver'
    | 'big_ticket'
    | 'hisaab_master'
    | 'settle_speedster'
    | 'foodie'
    | 'wanderlust'
    | 'party_animal'
    | 'shopaholic'
    | 'night_owl'
    | 'team_player';

type TitleCopy = { name: string; line: string };

/**
 * Every title is about what someone did, never about money they owe.
 * Roast names only show when the viewer turns Roast mode on.
 */
export const TITLE_COPY: Record<TitleId, { kind: TitleCopy; roast: TitleCopy }> = {
    main_character: {
        kind: { name: 'Main Character', line: 'Biggest share of the fun' },
        roast: { name: 'Kharcha King', line: 'The wallet never rests' },
    },
    group_atm: {
        kind: { name: 'Group ka ATM', line: 'Paid the most upfront' },
        roast: { name: 'Chalta Phirta ATM', line: 'Swipes first, asks later' },
    },
    saver: {
        kind: { name: 'Paisa Bachao Pro', line: 'In on the plans, light on the bill' },
        roast: { name: 'Kanjoos Makhichoos', line: 'Wallet on airplane mode' },
    },
    big_ticket: {
        kind: { name: 'Big Ticket', line: 'Paid the single biggest bill' },
        roast: { name: 'Big Ticket', line: 'One swipe, whole budget' },
    },
    hisaab_master: {
        kind: { name: 'Hisaab Master', line: 'Logged the most expenses' },
        roast: { name: 'Group ka Munim', line: 'Not one rupee escapes' },
    },
    settle_speedster: {
        kind: { name: 'Settle Speedster', line: 'Settles up the most' },
        roast: { name: 'Settle Speedster', line: 'Hisaab clear, conscience clear' },
    },
    foodie: {
        kind: { name: 'Foodie No. 1', line: 'Food is most of their share' },
        roast: { name: 'Foodie No. 1', line: 'Lives to eat, splits to survive' },
    },
    wanderlust: {
        kind: { name: 'Wanderlust', line: 'Travel is most of their share' },
        roast: { name: 'Wanderlust', line: 'Always one cab away' },
    },
    party_animal: {
        kind: { name: 'Party Animal', line: 'Fun is most of their share' },
        roast: { name: 'Party Animal', line: 'Plans first, sleep later' },
    },
    shopaholic: {
        kind: { name: 'Shopaholic', line: 'Shopping is most of their share' },
        roast: { name: 'Shopaholic', line: 'Add to cart is a lifestyle' },
    },
    night_owl: {
        kind: { name: 'Night Owl', line: 'Adds the most expenses after 11 PM' },
        roast: { name: 'Night Owl', line: 'Spends while the group sleeps' },
    },
    team_player: {
        kind: { name: 'Team Player', line: 'Always part of the plan' },
        roast: { name: 'Team Player', line: 'Shows up, splits fair' },
    },
};

const CATEGORY_TITLES: { id: TitleId; tags: Tag[] }[] = [
    { id: 'foodie', tags: ['Food', 'Groceries'] },
    { id: 'wanderlust', tags: ['Travel', 'Transport'] },
    { id: 'party_animal', tags: ['Entertainment'] },
    { id: 'shopaholic', tags: ['Shopping'] },
];

/** A category title needs the category to be at least this part of the member's own share. */
const CATEGORY_TITLE_MIN_PART = 0.4;
const NIGHT_OWL_FROM_HOUR = 23;
const NIGHT_OWL_TO_HOUR = 4;

export type MemberStat = {
    personId: string;
    /** What they paid upfront for expenses. */
    paid: number;
    /** Their own part of the expenses. */
    share: number;
    /** Number of expenses they were part of. */
    expenseCount: number;
};

export type MemberTitle = { personId: string; titleId: TitleId };

export type GroupStats = {
    expenseCount: number;
    totalSpent: number;
    perHead: number;
    dailyAverage: number;
    topCategory: { tag: Tag; amount: number; percent: number } | null;
    biggestExpense: { description: string; amount: number; paidById: string } | null;
    busiestDay: { date: string; amount: number } | null;
    members: MemberStat[];
    /** Empty until the group has enough activity (see MIN_* above). */
    titles: MemberTitle[];
};

const fromMinor = (minor: number) => minor / 100;

function payerMinor(t: Transaction): Map<string, number> {
    const out = new Map<string, number>();
    if (t.payers && t.payers.length > 0) {
        for (const p of t.payers) out.set(p.personId, (out.get(p.personId) ?? 0) + toMinorUnits(p.amount));
    } else {
        out.set(t.paidById, toMinorUnits(t.amount));
    }
    return out;
}

function daysInclusive(first: string, last: string): number {
    const a = Date.parse(first + 'T00:00:00Z');
    const b = Date.parse(last + 'T00:00:00Z');
    if (Number.isNaN(a) || Number.isNaN(b)) return 1;
    return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

function isNightTime(iso: string | undefined): boolean {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    const h = d.getHours();
    return h >= NIGHT_OWL_FROM_HOUR || h < NIGHT_OWL_TO_HOUR;
}

/**
 * Group stats and fun member titles, computed from transactions the app already has.
 * Only `expense` rows count as spending; settlements count only for Settle Speedster.
 * Each member gets at most one title, and everyone gets one once titles unlock.
 */
export function computeGroupStats(transactions: Transaction[], memberIds: string[]): GroupStats {
    const memberSet = new Set(memberIds);
    const expenses = transactions.filter((t) => t.type === 'expense');
    const settlements = transactions.filter((t) => t.type === 'settlement');

    const paid = new Map<string, number>();
    const share = new Map<string, number>();
    const count = new Map<string, number>();
    const shareByTag = new Map<string, Map<Tag, number>>();
    const tagTotal = new Map<Tag, number>();
    const dayTotal = new Map<string, number>();
    let totalMinor = 0;
    let biggest: Transaction | null = null;

    for (const t of expenses) {
        const amountMinor = toMinorUnits(t.amount);
        totalMinor += amountMinor;
        tagTotal.set(t.tag, (tagTotal.get(t.tag) ?? 0) + amountMinor);
        dayTotal.set(t.date, (dayTotal.get(t.date) ?? 0) + amountMinor);
        if (!biggest || t.amount > biggest.amount) biggest = t;

        payerMinor(t).forEach((m, id) => paid.set(id, (paid.get(id) ?? 0) + m));
        calculateShares(t).forEach((amount, id) => {
            const m = toMinorUnits(amount);
            share.set(id, (share.get(id) ?? 0) + m);
            count.set(id, (count.get(id) ?? 0) + 1);
            const byTag = shareByTag.get(id) ?? new Map<Tag, number>();
            byTag.set(t.tag, (byTag.get(t.tag) ?? 0) + m);
            shareByTag.set(id, byTag);
        });
    }

    const members: MemberStat[] = memberIds.map((id) => ({
        personId: id,
        paid: fromMinor(paid.get(id) ?? 0),
        share: fromMinor(share.get(id) ?? 0),
        expenseCount: count.get(id) ?? 0,
    }));

    let topCategory: GroupStats['topCategory'] = null;
    let topCategoryMinor = 0;
    for (const [tag, m] of tagTotal) {
        if (m > topCategoryMinor) {
            topCategoryMinor = m;
            topCategory = { tag, amount: fromMinor(m), percent: Math.round((m / totalMinor) * 100) };
        }
    }

    let busiestDay: GroupStats['busiestDay'] = null;
    let busiestMinor = 0;
    for (const [date, m] of dayTotal) {
        if (m > busiestMinor) {
            busiestMinor = m;
            busiestDay = { date, amount: fromMinor(m) };
        }
    }

    const dates = expenses.map((t) => t.date).sort();
    const days = dates.length ? daysInclusive(dates[0], dates[dates.length - 1]) : 1;
    const activeMembers = members.filter((m) => m.expenseCount > 0);

    const stats: GroupStats = {
        expenseCount: expenses.length,
        totalSpent: fromMinor(totalMinor),
        perHead: activeMembers.length ? fromMinor(Math.round(totalMinor / activeMembers.length)) : 0,
        dailyAverage: expenses.length ? fromMinor(Math.round(totalMinor / days)) : 0,
        topCategory,
        biggestExpense: biggest ? { description: biggest.description, amount: biggest.amount, paidById: biggest.paidById } : null,
        busiestDay,
        members,
        titles: [],
    };

    if (expenses.length < MIN_EXPENSES_FOR_TITLES || activeMembers.length < MIN_MEMBERS_FOR_TITLES) {
        return stats;
    }

    // ---- Titles: hand them out in order; nobody gets two. ----
    const titled = new Map<string, TitleId>();
    const free = () => memberIds.filter((id) => !titled.has(id));
    const give = (titleId: TitleId, score: (id: string) => number, pickLowest = false) => {
        let best: string | null = null;
        let bestScore = 0;
        for (const id of free()) {
            const s = score(id);
            if (!(s > 0)) continue;
            if (best === null || (pickLowest ? s < bestScore : s > bestScore)) {
                best = id;
                bestScore = s;
            }
        }
        if (best !== null) titled.set(best, titleId);
    };

    const authored = new Map<string, number>();
    const nightAuthored = new Map<string, number>();
    for (const t of expenses) {
        if (!t.createdBy || !memberSet.has(t.createdBy)) continue;
        authored.set(t.createdBy, (authored.get(t.createdBy) ?? 0) + 1);
        if (isNightTime(t.createdAt)) nightAuthored.set(t.createdBy, (nightAuthored.get(t.createdBy) ?? 0) + 1);
    }
    const settledBy = new Map<string, number>();
    for (const t of settlements) {
        payerMinor(t).forEach((_m, id) => settledBy.set(id, (settledBy.get(id) ?? 0) + 1));
    }
    const biggestPaidBy = biggest ? payerMinor(biggest) : new Map<string, number>();

    give('main_character', (id) => share.get(id) ?? 0);
    give('group_atm', (id) => paid.get(id) ?? 0);
    // Smallest share among people who were in at least half the expenses.
    give('saver', (id) => ((count.get(id) ?? 0) * 2 >= expenses.length ? share.get(id) ?? 0 : 0), true);
    give('big_ticket', (id) => biggestPaidBy.get(id) ?? 0);
    give('hisaab_master', (id) => authored.get(id) ?? 0);
    give('settle_speedster', (id) => settledBy.get(id) ?? 0);
    for (const { id: titleId, tags } of CATEGORY_TITLES) {
        give(titleId, (id) => {
            const own = share.get(id) ?? 0;
            const byTag = shareByTag.get(id);
            if (!own || !byTag) return 0;
            const inCategory = tags.reduce((sum, tag) => sum + (byTag.get(tag) ?? 0), 0);
            return inCategory / own >= CATEGORY_TITLE_MIN_PART ? inCategory : 0;
        });
    }
    give('night_owl', (id) => nightAuthored.get(id) ?? 0);

    // Everyone who took part gets a title; members with no activity get none.
    stats.titles = memberIds
        .filter((id) => titled.has(id) || (count.get(id) ?? 0) > 0)
        .map((id) => ({ personId: id, titleId: titled.get(id) ?? 'team_player' }));
    return stats;
}
