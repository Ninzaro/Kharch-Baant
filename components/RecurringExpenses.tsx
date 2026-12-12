import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import * as api from '../services/apiService';
import { qk, useRecurringExpensesQuery } from '../services/queries';
import { formatMoney } from '../utils/money';
import { frequencyPhrase, shortDay } from '../utils/recurring';

interface RecurringExpensesProps {
    groupId: string;
    currency: string;
    currentUserId: string;
    /** people.id of the group owner, who can stop any series. */
    groupOwnerId?: string;
}

/** The group's running repeat expenses, each with a Stop button for whoever may stop it. */
const RecurringExpenses: React.FC<RecurringExpensesProps> = ({ groupId, currency, currentUserId, groupOwnerId }) => {
    const qc = useQueryClient();
    const { data: series = [] } = useRecurringExpensesQuery(groupId);
    const [busyId, setBusyId] = useState<string | null>(null);

    const running = series.filter((s) => s.active);
    if (running.length === 0) return null;

    const stop = async (id: string, description: string) => {
        setBusyId(id);
        try {
            await api.stopRecurringExpense(id);
            toast.success(`${description} won't be added again`);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not stop it. Try again.');
        } finally {
            setBusyId(null);
            await Promise.all([
                qc.invalidateQueries({ queryKey: qk.recurringExpenses(groupId) }),
                qc.invalidateQueries({ queryKey: qk.transactions(currentUserId) }),
            ]);
        }
    };

    return (
        <section aria-label="Repeating expenses" className="mb-4 rounded-lg border border-border bg-card p-3">
            <h3 className="text-sm font-semibold text-foreground mb-2">Repeating</h3>
            <ul className="flex flex-col gap-2">
                {running.map((s) => {
                    const canStop = s.createdBy === currentUserId || groupOwnerId === currentUserId;
                    return (
                        <li key={s.id} className="flex items-center justify-between gap-2">
                            <span className="min-w-0 text-sm">
                                <span className="block truncate text-foreground">
                                    {s.description} · {formatMoney(s.amount, currency)}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                    {frequencyPhrase(s.frequency)}, next on {shortDay(s.nextDate)}
                                </span>
                            </span>
                            {canStop && (
                                <button
                                    type="button"
                                    disabled={busyId === s.id}
                                    onClick={() => stop(s.id, s.description)}
                                    className="shrink-0 px-3 py-1.5 text-sm rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
                                >
                                    Stop
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
};

export default RecurringExpenses;
