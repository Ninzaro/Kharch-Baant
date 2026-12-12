import React from 'react';
import { Transaction, Person, PaymentSource } from '../types';
import { calculateShares } from '../utils/calculations';
import Avatar from './Avatar';
import TransactionHistory from './TransactionHistory';
import ExpenseComments from './ExpenseComments';

const SPLIT_LABELS: Record<string, string> = {
    equal: 'equally',
    unequal: 'by amount',
    percentage: 'by percentage',
    shares: 'by shares',
};

interface TransactionDetailModalProps {
    transaction: Transaction;
    groupMembers: Person[];
    paymentSources: PaymentSource[];
    onClose: () => void;
    onEdit?: (transaction: Transaction) => void;
    /** Start a new expense prefilled from this one. */
    onDuplicate?: (transaction: Transaction) => void;
    onDelete?: (transaction: Transaction) => void;
    /** people.id of whoever is signed in. */
    currentUserId?: string;
    /** people.id of the group owner. */
    groupOwnerId?: string;
}

const TransactionDetailModal: React.FC<TransactionDetailModalProps> = ({
    transaction,
    groupMembers,
    paymentSources,
    onClose,
    onEdit,
    onDuplicate,
    onDelete,
    currentUserId,
    groupOwnerId,
}) => {
    if (!transaction) return null;

    const isSettlement = transaction.type === 'settlement';
    const unknownPerson = { id: '', name: 'Unknown', avatarUrl: null };
    const findMember = (id?: string) => groupMembers.find(p => p.id === id);

    // Find the payer
    const payer = findMember(transaction.paidById);

    // A settlement has one payer and one receiver: the other participant
    const receiver = isSettlement
        ? findMember(transaction.split?.participants?.find(p => p.personId !== transaction.paidById)?.personId)
        : undefined;

    // Each person's share of an expense, in the order they were added
    const shares = isSettlement ? new Map<string, number>() : calculateShares(transaction);

    // Find payment source
    const paymentSource = paymentSources.find(ps => ps.id === transaction.paymentSourceId);

    // Simple amount formatting
    const formatAmount = (amount: number) => {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR'
        }).format(amount);
    };

    // Simple date formatting
    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleDateString('en-IN');
    };

    return (
        <div className="fixed inset-0 bg-overlay/60 flex items-center justify-center z-50 p-4">
            <div className="bg-card rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-border">
                    <div>
                        <h1 className="text-xl font-semibold text-foreground">{isSettlement ? 'Settlement' : 'Expense details'}</h1>
                        <p className="text-sm text-muted-foreground">{formatDate(transaction.date)}</p>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="text-muted-foreground hover:text-foreground text-2xl"
                    >
                        ×
                    </button>
                </div>

                {/* Content */}
                <div className="p-6 space-y-4">
                    {isSettlement ? (
                        <div className="rounded-lg border border-border p-4 space-y-4">
                            <p className="text-3xl font-bold text-success tabular-nums">
                                {formatAmount(transaction.amount)}
                            </p>
                            <div className="flex items-center gap-3">
                                <Avatar person={payer || unknownPerson} size="md" />
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">From</p>
                                    <p className="text-foreground font-medium break-words">{payer?.name || 'Unknown'}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-3">
                                <Avatar person={receiver || unknownPerson} size="md" />
                                <div className="min-w-0">
                                    <p className="text-xs text-muted-foreground">To</p>
                                    <p className="text-foreground font-medium break-words">{receiver?.name || 'Unknown'}</p>
                                </div>
                            </div>
                            {transaction.comment && (
                                <p className="text-sm text-muted-foreground italic">{transaction.comment}</p>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* Basic Info */}
                            <div className="rounded-lg border border-border p-4 space-y-3">
                                <p className="text-foreground font-medium break-words">{transaction.description}</p>
                                <p className="text-3xl font-bold text-foreground tabular-nums">
                                    {formatAmount(transaction.amount)}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                    <span className="px-2 py-1 rounded-full bg-muted text-muted-foreground">{transaction.tag}</span>
                                    {transaction.type !== 'expense' && (
                                        <span className="px-2 py-1 rounded-full bg-warning/20 text-warning">{transaction.type}</span>
                                    )}
                                </div>
                                {transaction.comment && (
                                    <p className="text-sm text-muted-foreground italic">{transaction.comment}</p>
                                )}
                            </div>

                            {/* Payer Info */}
                            <div className="rounded-lg border border-border p-4">
                                <h3 className="text-sm font-medium text-muted-foreground mb-3">Paid by</h3>
                                <div className="space-y-3">
                                    {(transaction.payers && transaction.payers.length > 0
                                        ? transaction.payers
                                        : [{ personId: transaction.paidById, amount: transaction.amount }]
                                    ).map(p => {
                                        const person = findMember(p.personId);
                                        return (
                                            <div key={p.personId} className="flex items-center gap-3">
                                                <Avatar person={person || unknownPerson} size="sm" />
                                                <p className="flex-1 min-w-0 text-foreground font-medium break-words">{person?.name || 'Unknown'}</p>
                                                <p className="text-sm text-foreground tabular-nums">{formatAmount(p.amount)}</p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Split Details */}
                            {shares.size > 0 && (
                                <div className="rounded-lg border border-border p-4">
                                    <h3 className="text-sm font-medium text-muted-foreground mb-3">
                                        Split {SPLIT_LABELS[transaction.split.mode] ?? ''} between {shares.size}
                                    </h3>
                                    <div className="space-y-2">
                                        {[...shares.entries()].map(([personId, share]) => {
                                            const person = findMember(personId);
                                            return (
                                                <div key={personId} className="flex items-center gap-3">
                                                    <Avatar person={person || unknownPerson} size="xs" />
                                                    <p className="flex-1 min-w-0 text-sm text-foreground break-words">{person?.name || 'Unknown'}</p>
                                                    <p className="text-sm text-muted-foreground tabular-nums">{formatAmount(share)}</p>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {/* Payment Source */}
                    {paymentSource && (
                        <div className="rounded-lg border border-border p-4 flex items-center gap-3">
                            <span className="text-sm" aria-hidden>💳</span>
                            <div>
                                <p className="text-foreground font-medium">{paymentSource.name}</p>
                                <p className="text-sm text-muted-foreground">{paymentSource.type}</p>
                            </div>
                        </div>
                    )}

                    {transaction.recurringId && (
                        <p className="text-sm text-muted-foreground">This expense repeats. You can stop it from the group page.</p>
                    )}

                    <ExpenseComments
                        transactionId={transaction.id}
                        groupMembers={groupMembers}
                        currentUserId={currentUserId}
                        groupOwnerId={groupOwnerId}
                    />
                    <TransactionHistory transaction={transaction} groupMembers={groupMembers} formatAmount={formatAmount} />
                </div>

                {/* Footer */}
                <div className="flex items-center justify-end p-6 border-t border-border">
                    <div className="flex items-center gap-3">
                        {onDelete && (
                            <button
                                onClick={() => onDelete(transaction)}
                                className="px-4 py-2 text-destructive hover:bg-destructive/20 rounded-lg transition-colors"
                            >
                                Delete
                            </button>
                        )}
                        {onDuplicate && transaction.type !== 'settlement' && (
                            <button
                                onClick={() => onDuplicate(transaction)}
                                className="px-4 py-2 text-foreground hover:bg-muted rounded-lg transition-colors"
                            >
                                Add again
                            </button>
                        )}
                        {onEdit && (
                            <button
                                onClick={() => onEdit(transaction)}
                                className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors"
                            >
                                Edit
                            </button>
                        )}
                        <button
                            onClick={onClose}
                            className="px-4 py-2 bg-muted hover:bg-muted text-foreground rounded-lg transition-colors"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default TransactionDetailModal;