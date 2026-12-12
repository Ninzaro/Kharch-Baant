import React, { useMemo } from 'react';
import { Transaction } from '../types';
import { monthlySpending, monthLabel } from '../utils/monthlySpending';

interface MonthlySpendingProps {
    transactions: Transaction[];
    formatAmount: (amount: number) => string;
}

/** Group spending month by month. Shown once a group spans two or more months. */
const MonthlySpending: React.FC<MonthlySpendingProps> = ({ transactions, formatAmount }) => {
    const rows = useMemo(() => monthlySpending(transactions), [transactions]);
    if (rows.length < 2) return null;
    const max = Math.max(...rows.map((r) => r.total));

    return (
        <div className="space-y-4" data-testid="monthly-spending">
            <h3 className="text-lg font-semibold text-foreground">Month by month</h3>
            <ul className="space-y-3">
                {rows.map((r) => (
                    <li key={r.month}>
                        <div className="flex justify-between text-sm mb-1">
                            <span className="text-muted-foreground font-medium">{monthLabel(r.month)}</span>
                            <span className="text-muted-foreground tabular-nums">
                                {formatAmount(r.total)} · {r.count} {r.count === 1 ? 'expense' : 'expenses'}
                            </span>
                        </div>
                        <div className="h-2.5 bg-card rounded-full overflow-hidden">
                            <div
                                className="h-full bg-primary rounded-full"
                                style={{ width: `${max > 0 ? (r.total / max) * 100 : 0}%` }}
                            />
                        </div>
                    </li>
                ))}
            </ul>
        </div>
    );
};

export default MonthlySpending;
