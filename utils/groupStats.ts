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

const add = <K>(map: Map<K, number>, key: K, by: number) => map.set(key, (map.get(key) ?? 0) + by);

/** Key with the largest positive value, or null. */
function largestEntry<K>(map: Map<K, number>): [K, number] | null {
    let best: [K, number] | null = null;
    for (const entry of map) {
        if (entry[1] > (best?.[1] ?? 0)) best = entry;
    }
    return best;
}

type Tally = {
    totalMinor: number;
    paid: Map<string, number>;
    share: Map<string, number>;
    count: Map<string, number>;
    shareByTag: Map<string, Map<Tag, number>>;
    tagTotal: Map<Tag, number>;
    dayTotal: Map<string, number>;
    biggest: Transaction | null;
};

/** All amounts in paise so sums stay exact. */
function tallyExpenses(expenses: Transaction[]): Tally {
    const tally: Tally = {
        totalMinor: 0,
        paid: new Map(),
        share: new Map(),
        count: new Map(),
        shareByTag: new Map(),
        tagTotal: new Map(),
        dayTotal: new Map(),
        biggest: null,
    };
    for (const t of expenses) {
        const amountMinor = toMinorUnits(t.amount);
        tally.totalMinor += amountMinor;
        add(tally.tagTotal, t.tag, amountMinor);
        add(tally.dayTotal, t.date, amountMinor);
        if (!tally.biggest || t.amount > tally.biggest.amount) tally.biggest = t;
        payerMinor(t).forEach((m, id) => add(tally.paid, id, m));
        calculateShares(t).forEach((amount, id) => {
            const m = toMinorUnits(amount);
            add(tally.share, id, m);
            add(tally.count, id, 1);
            const byTag = tally.shareByTag.get(id) ?? new Map<Tag, number>();
            add(byTag, t.tag, m);
            tally.shareByTag.set(id, byTag);
        });
    }
    return tally;
}

/** Hand out titles in a fixed order; nobody gets two. */
function assignTitles(
    memberIds: string[],
    expenses: Transaction[],
    settlements: Transaction[],
    tally: Tally,
): MemberTitle[] {
    const memberSet = new Set(memberIds);
    const titled = new Map<string, TitleId>();
    const give = (titleId: TitleId, score: (id: string) => number, pickLowest = false) => {
        let best: string | null = null;
        let bestScore = 0;
        for (const id of memberIds) {
            const s = titled.has(id) ? 0 : score(id);
            const better = pickLowest ? s < bestScore : s > bestScore;
            if (s > 0 && (best === null || better)) {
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
        add(authored, t.createdBy, 1);
        if (isNightTime(t.createdAt)) add(nightAuthored, t.createdBy, 1);
    }
    const settledBy = new Map<string, number>();
    for (const t of settlements) payerMinor(t).forEach((_m, id) => add(settledBy, id, 1));
    const biggestPaidBy = tally.biggest ? payerMinor(tally.biggest) : new Map<string, number>();
    const { share, paid, count, shareByTag } = tally;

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
    return memberIds
        .filter((id) => titled.has(id) || (count.get(id) ?? 0) > 0)
        .map((id) => ({ personId: id, titleId: titled.get(id) ?? 'team_player' }));
}

/**
 * Group stats and fun member titles, computed from transactions the app already has.
 * Only `expense` rows count as spending; settlements count only for Settle Speedster.
 * Each member gets at most one title, and everyone gets one once titles unlock.
 */
export function computeGroupStats(transactions: Transaction[], memberIds: string[]): GroupStats {
    const expenses = transactions.filter((t) => t.type === 'expense');
    const settlements = transactions.filter((t) => t.type === 'settlement');
    const tally = tallyExpenses(expenses);
    const { totalMinor, biggest } = tally;

    const members: MemberStat[] = memberIds.map((id) => ({
        personId: id,
        paid: fromMinor(tally.paid.get(id) ?? 0),
        share: fromMinor(tally.share.get(id) ?? 0),
        expenseCount: tally.count.get(id) ?? 0,
    }));
    const activeMembers = members.filter((m) => m.expenseCount > 0);

    const topTag = largestEntry(tally.tagTotal);
    const topDay = largestEntry(tally.dayTotal);
    const dates = expenses.map((t) => t.date).sort((a, b) => a.localeCompare(b));
    // Not dates.at(-1): Array.prototype.at is missing on Android WebViews before Chrome 92.
    const lastDate = dates.reduce((latest, d) => (d > latest ? d : latest), dates[0]);
    const days = dates.length ? daysInclusive(dates[0], lastDate) : 1;

    const stats: GroupStats = {
        expenseCount: expenses.length,
        totalSpent: fromMinor(totalMinor),
        perHead: activeMembers.length ? fromMinor(Math.round(totalMinor / activeMembers.length)) : 0,
        dailyAverage: expenses.length ? fromMinor(Math.round(totalMinor / days)) : 0,
        topCategory: topTag
            ? { tag: topTag[0], amount: fromMinor(topTag[1]), percent: Math.round((topTag[1] / totalMinor) * 100) }
            : null,
        biggestExpense: biggest ? { description: biggest.description, amount: biggest.amount, paidById: biggest.paidById } : null,
        busiestDay: topDay ? { date: topDay[0], amount: fromMinor(topDay[1]) } : null,
        members,
        titles: [],
    };

    if (expenses.length >= MIN_EXPENSES_FOR_TITLES && activeMembers.length >= MIN_MEMBERS_FOR_TITLES) {
        stats.titles = assignTitles(memberIds, expenses, settlements, tally);
    }
    return stats;
}
