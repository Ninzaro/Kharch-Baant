import { Transaction } from '../types';

export type MonthTotal = { month: string; total: number; count: number };

/**
 * Expense totals per calendar month ("2026-11"), oldest first. Settlements are left out,
 * since they move money between people rather than spend it.
 */
export function monthlySpending(transactions: Transaction[]): MonthTotal[] {
    const byMonth = new Map<string, MonthTotal>();
    for (const t of transactions) {
        if (t.type === 'settlement' || !t.date) continue;
        const month = t.date.slice(0, 7);
        const row = byMonth.get(month) ?? { month, total: 0, count: 0 };
        row.total = Math.round((row.total + t.amount) * 100) / 100;
        row.count += 1;
        byMonth.set(month, row);
    }
    return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** "2026-11" -> "Nov 2026" */
export function monthLabel(month: string): string {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}
