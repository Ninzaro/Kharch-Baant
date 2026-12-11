import React from 'react';
import { Person, Transaction } from '../types';
import { useTransactionHistoryQuery } from '../services/queries';
import { describeChange } from '../utils/transactionHistory';

interface TransactionHistoryProps {
    transaction: Transaction;
    groupMembers: Person[];
    formatAmount: (amount: number) => string;
}

const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });

/** Who added a transaction and every edit since, newest first. */
const TransactionHistory: React.FC<TransactionHistoryProps> = ({ transaction, groupMembers, formatAmount }) => {
    const { data: changes, isLoading, isError } = useTransactionHistoryQuery(transaction.id, transaction.updatedAt);
    const nameOf = (id?: string) => groupMembers.find((m) => m.id === id)?.name ?? 'A former member';

    return (
        <div className="rounded-lg border border-border p-4">
            <h3 className="text-sm font-medium text-muted-foreground mb-3">History</h3>
            <ol className="space-y-3">
                {isLoading && <li className="text-sm text-muted-foreground">Loading history…</li>}
                {isError && <li className="text-sm text-muted-foreground">Edit history isn't available right now.</li>}
                {changes?.map((change) => {
                    const lines = describeChange(change, {
                        nameOf: (id) => nameOf(id),
                        formatAmount,
                        current: transaction,
                    });
                    return (
                        <li key={change.id} className="text-sm">
                            <p className="text-foreground">
                                <span className="font-medium">{change.changedBy ? nameOf(change.changedBy) : 'Someone'}</span>
                                <span className="text-muted-foreground"> edited · {formatWhen(change.changedAt)}</span>
                            </p>
                            <ul className="mt-1 space-y-0.5 text-muted-foreground">
                                {lines.map((line) => (
                                    <li key={line} className="break-words">{line}</li>
                                ))}
                            </ul>
                        </li>
                    );
                })}
                {changes && changes.length === 0 && (
                    <li className="text-sm text-muted-foreground">No edits since it was added.</li>
                )}
                {(transaction.createdBy || transaction.createdAt) && (
                    <li className="text-sm">
                        <span className="font-medium text-foreground">{transaction.createdBy ? nameOf(transaction.createdBy) : 'Someone'}</span>
                        <span className="text-muted-foreground"> added it{transaction.createdAt ? ` · ${formatWhen(transaction.createdAt)}` : ''}</span>
                    </li>
                )}
            </ol>
        </div>
    );
};

export default TransactionHistory;
