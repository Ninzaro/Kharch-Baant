import React, { useRef, useState } from 'react';
import { animate, motion, useMotionValue, useMotionValueEvent, useTransform, type PanInfo } from 'motion/react';
import { Transaction, Person, Currency } from '../types';
import { EditIcon, DeleteIcon } from './icons/Icons';
import { ButtonGroup, ButtonGroupItem } from './ui/button-group';
import { formatCurrencySafe } from '../utils/money';
import { useIsPhone } from './BaseModal';
import { haptics } from '../lib/haptics';

/** How far a row slides to show Edit or Delete, and how far it must be dragged. */
const REVEAL = 88;
const THRESHOLD = 48;
const SNAP = { type: 'spring', stiffness: 520, damping: 40 } as const;

interface TransactionItemProps {
    transaction: Transaction;
    peopleMap: Map<string, Person>;
    currentUserId: string;
    currency: Currency;
    onEdit: (transaction: Transaction) => void;
    onDelete: (id: string) => void;
    onViewDetails?: (transaction: Transaction) => void;
}

const TransactionItem: React.FC<TransactionItemProps> = ({ transaction, peopleMap, currentUserId, currency, onEdit, onDelete, onViewDetails }) => {
    const paidBy = peopleMap.get(transaction.paidById);
    const isSettlement = transaction.type === 'settlement';

    const formatDate = (dateString: string) => {
        const d = new Date(dateString + 'T00:00:00');
        return {
            month: d.toLocaleDateString('en-US', { month: 'short' }),
            day: d.getDate()
        };
    };

    const { month, day } = formatDate(transaction.date);

    const formatCurrency = (amount: number) => {
        return formatCurrencySafe(amount, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 }, 'en-IN');
    };

    // Clean up description for display
    let displayDescription = transaction.description;
    if (isSettlement && displayDescription.startsWith('Settlement: ')) {
        displayDescription = displayDescription.replace('Settlement: ', '');
    }

    // Settlement Flow Data
    const receiverId = isSettlement
        ? transaction.split?.participants?.find(p => p.personId !== transaction.paidById)?.personId
        : null;
    const receiver = receiverId ? peopleMap.get(receiverId) : null;

    // Phones: swipe left for Delete, right for Edit.
    const isPhone = useIsPhone();
    const x = useMotionValue(0);
    const [openSide, setOpenSide] = useState<'edit' | 'delete' | null>(null);
    const dragged = useRef(false);
    const pastThreshold = useRef(false);
    const editOpacity = useTransform(x, [0, THRESHOLD], [0, 1]);
    const deleteOpacity = useTransform(x, [-THRESHOLD, 0], [1, 0]);

    useMotionValueEvent(x, 'change', (v) => {
        const past = Math.abs(v) >= THRESHOLD;
        if (past !== pastThreshold.current) {
            pastThreshold.current = past;
            if (past && dragged.current) haptics.select();
        }
    });

    const snapTo = (side: 'edit' | 'delete' | null) => {
        setOpenSide(side);
        void animate(x, side === 'edit' ? REVEAL : side === 'delete' ? -REVEAL : 0, SNAP);
    };

    const onDragEnd = (_e: unknown, info: PanInfo) => {
        const end = x.get() + info.velocity.x * 0.08;
        if (end <= -THRESHOLD) snapTo('delete');
        else if (end >= THRESHOLD) snapTo('edit');
        else snapTo(null);
        // Let the click that follows a drag pass without opening the details.
        setTimeout(() => { dragged.current = false; }, 0);
    };

    const viewDetails = onViewDetails ? () => onViewDetails(transaction) : undefined;
    const openDetails = viewDetails
        ? () => {
            if (dragged.current) return;
            if (openSide) { snapTo(null); return; }
            viewDetails();
        }
        : undefined;

    const card = (
        <div
            role={openDetails ? 'button' : undefined}
            tabIndex={openDetails ? 0 : undefined}
            aria-label={openDetails ? `Open ${isSettlement ? 'settlement' : displayDescription}` : undefined}
            onClick={openDetails}
            onKeyDown={openDetails ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetails(); }
            } : undefined}
            className={`group relative bg-card rounded-xl border border-border p-3 transition-colors duration-200 ${openDetails ? 'cursor-pointer hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring' : ''}`}
        >
            {/*
              Three columns: date | middle (wraps to two lines) | amount.
              On phones the whole row opens the details, where Edit and Delete live,
              so names get the full width. Larger screens also show the action buttons.
            */}
            <div className="flex items-center gap-3 min-w-0">

                {/* 1. Date Column */}
                <div className="flex flex-col items-center justify-center w-11 h-11 bg-muted rounded-lg shrink-0">
                    <span className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wider leading-none mb-0.5">{month}</span>
                    <span className="text-base font-bold text-foreground leading-none">{day}</span>
                </div>

                {/* 2. Main Content — min-w-0 so long names wrap instead of overflowing */}
                <div className="flex-1 min-w-0 space-y-0.5">
                    {isSettlement && receiver ? (
                        <>
                            <div className="text-[10px] uppercase font-semibold tracking-wider text-success leading-none mb-1">
                                Settlement
                            </div>
                            <p className="text-sm font-medium text-foreground leading-snug line-clamp-2 break-words">
                                <span className="capitalize">{paidBy?.name ?? 'Someone'}</span>
                                <span className="text-muted-foreground font-normal"> paid </span>
                                <span className="capitalize">{receiver.name}</span>
                            </p>
                        </>
                    ) : (
                        <>
                            <h3 className="text-sm font-semibold text-foreground leading-snug line-clamp-2 break-words capitalize">
                                {displayDescription}
                            </h3>
                            <div className="text-xs text-muted-foreground leading-snug truncate">
                                {transaction.payers && transaction.payers.length > 0 ? (
                                    <span className="truncate block">
                                        {transaction.payers.map((p, i) => (
                                            <span key={p.personId}>
                                                {i > 0 && ', '}
                                                <span className="font-medium capitalize">{peopleMap.get(p.personId)?.name}</span> paid {formatCurrency(p.amount)}
                                            </span>
                                        ))}
                                    </span>
                                ) : (
                                    <span>
                                        Paid by <span className="font-medium capitalize">{paidBy?.name}</span>
                                    </span>
                                )}
                            </div>
                        </>
                    )}

                    {/* Comment */}
                    {transaction.comment && (
                        <p className="text-[11px] text-muted-foreground italic truncate before:content-['❝'] before:mr-0.5">
                            {transaction.comment}
                        </p>
                    )}
                </div>

                {/* 3. Amount & Actions — never shrinks */}
                <div className="flex flex-col items-end gap-1 shrink-0 self-center pl-1">
                    <span className={`text-sm font-semibold tabular-nums whitespace-nowrap ${isSettlement ? 'text-success' : 'text-foreground'}`}>
                        {formatCurrency(transaction.amount)}
                    </span>
                    {transaction.pendingSync && (
                        <span className="text-[10px] text-muted-foreground">Waiting to sync</span>
                    )}

                    <ButtonGroup className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                        <ButtonGroupItem
                            ariaLabel="Edit expense"
                            className="h-8 w-8 px-0 text-muted-foreground"
                            onClick={(e) => { e.stopPropagation(); onEdit(transaction); }}
                        >
                            <EditIcon width="16" height="16" />
                        </ButtonGroupItem>
                        <ButtonGroupItem
                            ariaLabel="Delete expense"
                            className="h-8 w-8 px-0 text-muted-foreground"
                            onClick={(e) => { e.stopPropagation(); onDelete(transaction.id); }}
                        >
                            <DeleteIcon width="16" height="16" />
                        </ButtonGroupItem>
                    </ButtonGroup>
                </div>

            </div>
        </div>
    );

    if (!isPhone) return card;

    return (
        <div className="swipe-row relative rounded-xl overflow-hidden">
            <div className="absolute inset-0 flex items-stretch justify-between" aria-hidden={!openSide}>
                <motion.button
                    type="button"
                    tabIndex={openSide === 'edit' ? 0 : -1}
                    style={{ opacity: editOpacity, width: REVEAL }}
                    className="flex flex-col items-center justify-center gap-1 bg-secondary text-secondary-foreground text-xs font-semibold"
                    onClick={() => { snapTo(null); onEdit(transaction); }}
                >
                    <EditIcon width="18" height="18" />
                    Edit
                </motion.button>
                <motion.button
                    type="button"
                    tabIndex={openSide === 'delete' ? 0 : -1}
                    style={{ opacity: deleteOpacity, width: REVEAL }}
                    className="flex flex-col items-center justify-center gap-1 bg-destructive text-destructive-foreground text-xs font-semibold"
                    onClick={() => { snapTo(null); haptics.light(); onDelete(transaction.id); }}
                >
                    <DeleteIcon width="18" height="18" />
                    Delete
                </motion.button>
            </div>
            <motion.div
                style={{ x }}
                drag="x"
                dragDirectionLock
                dragConstraints={{ left: -REVEAL, right: REVEAL }}
                dragElastic={0.12}
                dragMomentum={false}
                onDragStart={() => { dragged.current = true; }}
                onDragEnd={onDragEnd}
                className="relative"
            >
                {card}
            </motion.div>
        </div>
    );
};

export default TransactionItem;
