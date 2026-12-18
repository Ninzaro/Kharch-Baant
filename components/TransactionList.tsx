import React, { useState } from 'react';
import { Transaction, Person, Currency } from '../types';
import TransactionItem from './TransactionItem';

interface TransactionListProps {
    transactions: Transaction[];
    people: Person[];
    currentUserId: string;
    currency: Currency;
    onEdit: (transaction: Transaction) => void;
    onDelete: (id: string) => void;
    onViewDetails: (transaction: Transaction) => void;
}

// Long lists render in pages so a busy group stays quick to open and scroll.
export const TRANSACTION_PAGE_SIZE = 50;

const TransactionList: React.FC<TransactionListProps> = ({ transactions, people, currentUserId, currency, onEdit, onDelete, onViewDetails }) => {
    const [visibleCount, setVisibleCount] = useState(TRANSACTION_PAGE_SIZE);

    if (transactions.length === 0) {
        return (
            <div className="text-center py-10 px-4 bg-card/50 border border-dashed border-border rounded-xl">
                <p className="font-medium text-foreground">No expenses yet</p>
                <p className="text-sm text-muted-foreground mt-1">
                    Add a bill or settlement to see it here. If you set filters, try clearing them.
                </p>
            </div>
        );
    }

    // Use all people (current user is already included in people array)
    const peopleMap = new Map(people.map(p => [p.id, p]));

    return (
        <div className="space-y-3">
            {transactions.slice(0, visibleCount).map(transaction => (
                <TransactionItem
                    key={transaction.id}
                    transaction={transaction}
                    peopleMap={peopleMap}
                    currentUserId={currentUserId}
                    currency={currency}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onViewDetails={onViewDetails}
                />
            ))}
            {transactions.length > visibleCount && (
                <button
                    type="button"
                    onClick={() => setVisibleCount(count => count + TRANSACTION_PAGE_SIZE)}
                    className="w-full py-2.5 text-sm font-medium text-primary border border-border rounded-xl hover:bg-card/60"
                >
                    Show more ({transactions.length - visibleCount} older)
                </button>
            )}
        </div>
    );
};

export default TransactionList;
