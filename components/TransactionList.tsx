import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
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
            <div className="text-center py-10 px-4 bg-card border border-dashed border-border rounded-2xl">
                <EmptyReceipt />
                <p className="font-semibold text-foreground mt-4">No expenses yet</p>
                <p className="text-sm text-muted-foreground mt-1">
                    Add a bill or settlement to see it here. If you set filters, try clearing them.
                </p>
            </div>
        );
    }

    // Use all people (current user is already included in people array)
    const peopleMap = new Map(people.map(p => [p.id, p]));

    return (
        <div className="flex flex-col gap-3">
            <AnimatePresence initial={false}>
                {transactions.slice(0, visibleCount).map(transaction => (
                    <motion.div
                        key={transaction.id}
                        layout="position"
                        initial={{ opacity: 0, y: -10, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, x: -40, transition: { duration: 0.18 } }}
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    >
                        <TransactionItem
                            transaction={transaction}
                            peopleMap={peopleMap}
                            currentUserId={currentUserId}
                            currency={currency}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            onViewDetails={onViewDetails}
                        />
                    </motion.div>
                ))}
            </AnimatePresence>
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

/** A small receipt with two coins, drawn in the app's own colours. */
const EmptyReceipt: React.FC = () => (
    <svg width="96" height="80" viewBox="0 0 96 80" className="mx-auto" aria-hidden="true">
        <path
            d="M26 8h36a4 4 0 0 1 4 4v58l-6-4-6 4-6-4-6 4-6-4-6 4-6-4V12a4 4 0 0 1 4-4z"
            className="fill-card stroke-muted-foreground/50"
            strokeWidth="2"
            strokeLinejoin="round"
        />
        <path d="M32 22h24M32 32h18M32 42h22" className="stroke-muted-foreground/40" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="72" cy="56" r="11" className="fill-primary/20 stroke-primary" strokeWidth="2" />
        <circle cx="80" cy="44" r="8" className="fill-primary/10 stroke-primary/70" strokeWidth="2" />
        <path d="M68 56h8M72 52v8" className="stroke-primary" strokeWidth="2" strokeLinecap="round" />
    </svg>
);

export default TransactionList;
