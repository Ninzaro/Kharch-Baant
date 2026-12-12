import { Person, Transaction } from '../types';
import { calculateShares } from './calculations';

/** Quote a cell for CSV, and stop a spreadsheet from treating text like =SUM() as a formula. */
function cell(value: string | number): string {
    if (typeof value === 'number') return String(value);
    let text = value;
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const TYPE_LABEL: Record<Transaction['type'], string> = {
    expense: 'Expense',
    settlement: 'Settlement',
    adjustment: 'Adjustment',
};

/**
 * A group's transactions as CSV, oldest first: one row per transaction and one
 * column per member with their share. Opens in Excel and Google Sheets.
 */
export function groupSpreadsheetCsv(transactions: Transaction[], people: Person[], memberIds: string[]): string {
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? 'Former member';
    const members = memberIds.filter((id, i) => memberIds.indexOf(id) === i);
    const header = ['Date', 'Description', 'Category', 'Type', 'Amount', 'Paid by', ...members.map((id) => `${nameOf(id)} share`)];

    const rows = [...transactions]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((t) => {
            const shares = calculateShares(t);
            const paidBy =
                t.payers && t.payers.length > 1
                    ? t.payers.map((p) => `${nameOf(p.personId)} ${p.amount}`).join('; ')
                    : nameOf(t.paidById);
            return [
                t.date,
                t.description,
                t.type === 'settlement' ? '' : t.tag,
                TYPE_LABEL[t.type] ?? t.type,
                t.amount,
                paidBy,
                ...members.map((id) => Math.round((shares.get(id) ?? 0) * 100) / 100),
            ];
        });

    return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function spreadsheetFileName(groupName: string): string {
    const slug = groupName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group';
    return `${slug}-expenses.csv`;
}
