import type { Transaction, TransactionChange } from '../types';

// Turns one logged edit into short plain lines like "Amount: ₹500.00 → ₹600.00".

const SPLIT_LABELS: Record<string, string> = {
    equal: 'equally',
    unequal: 'by amount',
    percentage: 'by percentage',
    shares: 'by shares',
};

type Participant = { personId?: string };
type PayerValue = { personId?: string; amount?: number | string };

interface DescribeOptions {
    nameOf: (personId: string) => string;
    formatAmount: (amount: number) => string;
    /** The transaction as it is now, for fields an edit didn't touch. */
    current: Pick<Transaction, 'split'>;
}

const has = (values: Record<string, unknown>, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key);

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? `"${v}"` : 'none');

const formatDay = (v: unknown) => {
    if (typeof v !== 'string') return 'none';
    const d = new Date(`${v}T00:00:00`);
    return Number.isNaN(d.getTime())
        ? v
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const listNames = (ids: string[], nameOf: (id: string) => string) => {
    const names = ids.map(nameOf);
    return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
};

export function describeChange(change: TransactionChange, options: DescribeOptions): string[] {
    const { oldValues: before, newValues: after } = change;
    const { nameOf, formatAmount, current } = options;
    const money = (v: unknown) => (v == null || v === '' ? 'none' : formatAmount(Number(v)));
    const person = (v: unknown) => (typeof v === 'string' ? nameOf(v) : 'nobody');
    const lines: string[] = [];

    if (has(after, 'description')) lines.push(`Description: ${text(before.description)} → ${text(after.description)}`);
    if (has(after, 'amount')) lines.push(`Amount: ${money(before.amount)} → ${money(after.amount)}`);
    if (has(after, 'paid_by_id')) lines.push(`Paid by: ${person(before.paid_by_id)} → ${person(after.paid_by_id)}`);
    if (has(after, 'payers')) {
        const payers = (v: unknown) =>
            Array.isArray(v) && v.length > 0
                ? (v as PayerValue[]).map((p) => `${person(p.personId)} ${money(p.amount)}`).join(', ')
                : 'one payer';
        lines.push(`Payers: ${payers(before.payers)} → ${payers(after.payers)}`);
    }
    if (has(after, 'split_mode') || has(after, 'split_participants')) {
        const ids = (v: unknown) =>
            (Array.isArray(v) ? (v as Participant[]) : [])
                .map((p) => p.personId)
                .filter((id): id is string => typeof id === 'string');
        const currentIds = current.split.participants.map((p) => p.personId);
        const describe = (mode: unknown, participants: string[]) =>
            `${SPLIT_LABELS[String(mode)] ?? String(mode)} between ${listNames(participants, nameOf)}`;
        const oldMode = has(before, 'split_mode') ? before.split_mode : current.split.mode;
        const newMode = has(after, 'split_mode') ? after.split_mode : current.split.mode;
        const oldIds = has(before, 'split_participants') ? ids(before.split_participants) : currentIds;
        const newIds = has(after, 'split_participants') ? ids(after.split_participants) : currentIds;
        const oldText = describe(oldMode, oldIds);
        const newText = describe(newMode, newIds);
        lines.push(oldText === newText ? 'Split shares changed' : `Split: ${oldText} → ${newText}`);
    }
    if (has(after, 'date')) lines.push(`Date: ${formatDay(before.date)} → ${formatDay(after.date)}`);
    if (has(after, 'tag')) lines.push(`Category: ${before.tag ?? 'none'} → ${after.tag ?? 'none'}`);
    if (has(after, 'comment')) lines.push(`Note: ${text(before.comment)} → ${text(after.comment)}`);
    if (has(after, 'payment_source_id')) lines.push('Payment method changed');
    if (has(after, 'type')) lines.push(`Type: ${before.type ?? 'none'} → ${after.type ?? 'none'}`);

    return lines;
}
