
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Transaction, Person, TAGS, Tag, PaymentSource, SplitMode, Split, SplitParticipant, Payer, RecurringFrequency } from '../types';
import { REPEAT_OPTIONS, nextRepeatDate, shortDay } from '../utils/recurring';
import { classifyDescription } from '../services/tagClassifier';
import { getIconForCategory } from '../services/geminiService';
import CalendarModal from './CalendarModal';
import Avatar from './Avatar';
import { CalendarIcon, ChevronRightIcon, DeleteIcon, CheckIcon } from './icons/Icons'; // Assuming CheckIcon exists or I'll implement it
import { isCentExact, toMinorUnits } from '../utils/money';
import { evaluateAmountExpression, isAmountExpression } from '../utils/amountExpression';
import { materializeSplit } from '../utils/calculations';
import { ButtonGroup, ButtonGroupItem } from './ui/button-group';
import { Spinner } from './ui/spinner';
import { randomId } from '../lib/uuid';
import { motion, useDragControls, type PanInfo } from 'motion/react';
import { useIsPhone, SHEET_SPRING, shouldDismissSheet } from './BaseModal';
import { haptics } from '../lib/haptics';

// --- Types & Constants ---

interface TransactionFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (
        transaction: Omit<Transaction, 'id' | 'groupId'>,
        clientTransactionId?: string,
        /** Set when a new expense should be added again on a schedule. */
        repeat?: RecurringFrequency,
    ) => void | Promise<void>;
    transaction: Transaction | null;
    people: Person[];
    currentUserId: string;
    paymentSources: PaymentSource[];
    onAddNewPaymentSource: (type?: PaymentSource['type']) => void;
    lastAddedPaymentSourceId?: string;
    enableCuteIcons: boolean;
    currency: string;
    /** Prefill a new expense from this one ("Add again"). Ignored when editing. */
    template?: Transaction | null;
}

function currencyMark(code: string): string {
    try {
        const part = new Intl.NumberFormat(undefined, { style: 'currency', currency: code })
            .formatToParts(0)
            .find((p) => p.type === 'currency');
        return part?.value ?? code;
    } catch {
        return code;
    }
}

const splitModes: { id: SplitMode, label: string }[] = [
    { id: 'equal', label: 'Equally' },
    { id: 'unequal', label: 'Unequally' },
    { id: 'percentage', label: 'By %' },
    { id: 'shares', label: 'By Shares' },
];

type StepId = 'amount' | 'description' | 'paidBy' | 'split' | 'category' | 'date' | 'advanced';

// --- Helper Components ---

// 1. Timeline Node & Connector
interface TimelineNodeProps {
    state: 'idle' | 'active' | 'completed' | 'error';
    isLast?: boolean;
    onClick?: () => void;
}

const TimelineNode: React.FC<TimelineNodeProps> = ({ state, isLast, onClick }) => {
    return (
        <div className="flex flex-col items-center mr-4 self-stretch relative">
            {/* The Node */}
            <div
                onClick={onClick}
                className={`
                    w-4 h-4 rounded-full border-2 flex items-center justify-center z-10 transition-all duration-500 cursor-pointer
                    ${state === 'active' ? 'bg-background border-primary shadow-[0_0_15px_hsl(var(--primary)/0.6)] scale-125' : ''}
                    ${state === 'completed' ? 'bg-primary border-primary scale-100' : ''}
                    ${state === 'error' ? 'bg-background border-destructive shadow-[0_0_15px_hsl(var(--destructive)/0.6)] scale-125' : ''}
                    ${state === 'idle' ? 'bg-card border-border' : ''}
                `}
            >
                {state === 'completed' && <div className="w-1 h-1 bg-primary-foreground rounded-full" />}
            </div>

            {/* The Line segment below the node */}
            {!isLast && (
                <div className="flex-1 w-0.5 my-1 relative bg-card/50 rounded-full overflow-hidden">
                    <div className={`
                        absolute top-0 left-0 w-full bg-primary transition-all duration-700 ease-in-out
                        ${state === 'completed' ? 'h-full' : 'h-0'}
                        ${state === 'active' ? 'h-1/3 bg-primary/60' : ''}
                    `} />
                </div>
            )}
        </div>
    );
};

// --- Main Component ---

const TransactionFormModal: React.FC<TransactionFormModalProps> = ({
    isOpen, onClose, onSave, transaction, people, currentUserId, paymentSources, onAddNewPaymentSource, lastAddedPaymentSourceId, enableCuteIcons, currency, template = null
}) => {
    const moneyMark = currencyMark(currency);
    // --- State ---
    const [description, setDescription] = useState('');
    const [amount, setAmount] = useState<number | ''>('');
    // What's typed in the amount box; may be a sum like 450+230.
    const [amountText, setAmountText] = useState('');
    const [paidById, setPaidById] = useState(currentUserId);
    const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
    const [tag, setTag] = useState<Tag>(TAGS[0]);
    const [paymentSourceId, setPaymentSourceId] = useState<string | undefined>(undefined);
    const [paymentMenuOpen, setPaymentMenuOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [comment, setComment] = useState('');
    const [repeat, setRepeat] = useState<RecurringFrequency | ''>('');
    const submissionRef = useRef<{ fingerprint: string; transactionId: string } | null>(null);

    // UI State
    const [isSuggestingTag, setIsSuggestingTag] = useState(false);
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);
    const [activeStep, setActiveStep] = useState<StepId>('amount');
    const [touchedSteps, setTouchedSteps] = useState<Set<StepId>>(new Set());
    /** True only after the user picks a category in the select (or when editing an existing expense). */
    const [tagManuallySet, setTagManuallySet] = useState(false);

    // Split State
    const [splitMode, setSplitMode] = useState<SplitMode>('equal');
    const [splitParticipants, setSplitParticipants] = useState<string[]>([]);
    const [customSplitValues, setCustomSplitValues] = useState<Map<string, number>>(new Map());

    /** Split by shares: each selected person's amount of the total, rounded so it adds up exactly. */
    const shareAmounts = useMemo(() => {
        const total = Number(amount);
        if (splitMode !== 'shares' || !total || total <= 0) return new Map<string, number>();
        return materializeSplit(
            'shares',
            total,
            splitParticipants.map(id => ({ personId: id, value: customSplitValues.get(id) || 0 })),
        );
    }, [splitMode, amount, splitParticipants, customSplitValues]);

    // Multiple Payers State
    const [payerMode, setPayerMode] = useState<'single' | 'multiple'>('single');
    const [customPayerValues, setCustomPayerValues] = useState<Map<string, number>>(new Map());


    // Refs
    const amountRef = useRef<HTMLInputElement>(null);
    const descRef = useRef<HTMLInputElement>(null);

    // --- Initialization & Reset ---
    const resetForm = useCallback(() => {
        setDescription('');
        setAmount('');
        setAmountText('');
        setPaidById(currentUserId);
        setDate(new Date().toISOString().split('T')[0]);
        setTag(TAGS[0]); // UI default only — auto-classify may override until user picks manually
        setTagManuallySet(false);
        const defaultCash = paymentSources.find(p => p.type === 'Cash' && p.isActive !== false);
        setPaymentSourceId(defaultCash?.id);
        setPaymentMenuOpen(false);
        setComment('');
        setRepeat('');
        setSplitMode('equal');
        setSplitParticipants(people.map(p => p.id));
        setCustomSplitValues(new Map());
        setPayerMode('single');
        setSubmitting(false);
        setCustomPayerValues(new Map());
        setActiveStep('amount');
        setTouchedSteps(new Set());
    }, [currentUserId, people, paymentSources]);

    useEffect(() => {
        if (isOpen) {
            // Editing, or adding a copy of an earlier expense ("Add again").
            const source = transaction ?? template;
            if (source) {
                setDescription(source.description);
                setAmount(source.amount);
                setAmountText(String(source.amount));
                setPaidById(source.paidById);
                // A copy is a new expense, so it starts on today's date.
                setDate(transaction ? source.date : new Date().toISOString().split('T')[0]);
                setTag(source.tag);
                setTagManuallySet(true); // preserve existing category; do not auto-overwrite on edit
                setPaymentSourceId(source.paymentSourceId);
                setComment(source.comment || '');
                setRepeat('');
                setSplitMode(source.split.mode);
                setSplitParticipants(source.split.participants.map(p => p.personId));
                setCustomSplitValues(new Map(source.split.participants.map(p => [p.personId, p.value])));

                // Handle Payers
                if (source.payers && source.payers.length > 0) {
                    setPayerMode('multiple');
                    const pValues = new Map();
                    source.payers.forEach(p => pValues.set(p.personId, p.amount));
                    setCustomPayerValues(pValues);
                } else {
                    setPayerMode('single');
                    setCustomPayerValues(new Map());
                }

                setActiveStep('amount'); // Start at top for edits too
                setTouchedSteps(new Set(['amount', 'description', 'split', 'paidBy', 'category', 'date'])); // Assume all touched if Editing
            } else {
                // Create Mode
                resetForm();
                setTimeout(() => amountRef.current?.focus(), 100);
            }
        }
    }, [isOpen, transaction, template]);

    useEffect(() => {
        if (!lastAddedPaymentSourceId) return;
        setPaymentSourceId(lastAddedPaymentSourceId);
        setPaymentMenuOpen(false);
    }, [lastAddedPaymentSourceId]);

    // Update default payment source when paymentSources change (independent of reset)
    useEffect(() => {
        if (isOpen && !transaction && !paymentSourceId) {
            const cashSource = paymentSources.find(p => p.type === 'Cash' && p.isActive !== false);
            if (cashSource) setPaymentSourceId(cashSource.id);
        }
    }, [paymentSources, isOpen, transaction, paymentSourceId]);


    // --- Logic & Validation ---

    const handleStepFocus = (step: StepId) => {
        setActiveStep(step);
        setTouchedSteps(prev => new Set(prev).add(step));
    };

    const { splitTotal, isSplitValid, validationReason } = useMemo(() => {
        if (splitMode === 'equal' || !amount) {
            return { splitTotal: amount || 0, isSplitValid: splitParticipants.length > 0, validationReason: splitParticipants.length > 0 ? undefined : 'Select participants' };
        }

        const splitEntries = Array.from(customSplitValues.entries()) as Array<[string, number]>;
        const total: number = splitEntries
            .filter(([personId]) => splitParticipants.includes(personId))
            .reduce((sum: number, [, value]) => sum + value, 0);

        const numericAmount = Number(amount);

        const hasNegative = Array.from(customSplitValues.entries())
            .some(([personId, value]) => splitParticipants.includes(personId) && value < 0);
        if (hasNegative) {
            return { splitTotal: total, isSplitValid: false, validationReason: 'Values cannot be negative' };
        }

        if (splitMode === 'unequal') {
            const values: number[] = splitEntries
                .filter(([personId]) => splitParticipants.includes(personId))
                .map(([, value]: [string, number]) => value);
            if (!isCentExact(numericAmount) || values.some(value => !isCentExact(value))) {
                return { splitTotal: total, isSplitValid: false, validationReason: 'Use no more than 2 decimal places' };
            }
            const totalMinor = values.reduce((sum, value) => sum + toMinorUnits(value), 0);
            const ok = totalMinor === toMinorUnits(numericAmount);
            return { splitTotal: total, isSplitValid: ok, validationReason: ok ? undefined : `Total: ${total.toFixed(2)} / ${numericAmount.toFixed(2)}` };
        }
        if (splitMode === 'percentage') {
            const ok = total === 100;
            return { splitTotal: total, isSplitValid: ok, validationReason: ok ? undefined : `Total: ${total.toFixed(0)}% / 100%` };
        }
        if (splitMode === 'shares') {
            const ok = total > 0;
            return { splitTotal: total, isSplitValid: ok, validationReason: ok ? undefined : 'Must have shares' };
        }
        return { splitTotal: 0, isSplitValid: false, validationReason: 'Invalid' };
    }, [splitMode, customSplitValues, amount, splitParticipants]);

    const { payersTotal, isPayerValid, payerValidationReason } = useMemo(() => {
        if (payerMode === 'single') return { payersTotal: Number(amount), isPayerValid: !!paidById, payerValidationReason: undefined };

        const numericAmount = Number(amount);
        const payerValues: number[] = Array.from(customPayerValues.values());
        const total: number = payerValues.reduce((sum: number, val: number) => sum + val, 0);
        const hasSubcentValue = !isCentExact(numericAmount) || payerValues.some(value => !isCentExact(value));
        const totalMinor = payerValues.reduce((sum, value) => sum + toMinorUnits(value), 0);
        const isValid = !hasSubcentValue && totalMinor === toMinorUnits(numericAmount) && total > 0;

        return {
            payersTotal: total,
            isPayerValid: isValid,
            payerValidationReason: isValid
                ? undefined
                : hasSubcentValue
                    ? 'Use no more than 2 decimal places'
                    : `Total: ${total.toFixed(2)} / ${numericAmount.toFixed(2)}`
        };
    }, [payerMode, paidById, customPayerValues, amount]);

    // Helpers to determine step state
    const getStepState = (step: StepId): 'idle' | 'active' | 'completed' | 'error' => {
        if (activeStep === step) return 'active';

        // Error Conditions
        if (step === 'split' && !isSplitValid && touchedSteps.has('split')) return 'error';

        // Completion Conditions
        if (step === 'amount' && Number(amount) > 0 && isCentExact(Number(amount))) return 'completed';
        if (step === 'description' && description.trim().length > 0) return 'completed';
        if (step === 'split' && isSplitValid) return 'completed';
        if (step === 'paidBy' && paidById) return 'completed';
        if (step === 'category' && tag) return 'completed';
        if (step === 'date' && date) return 'completed';

        return 'idle';
    };

    const handleAmountTextChange = (raw: string) => {
        setAmountText(raw);
        if (raw.trim() === '') {
            setAmount('');
            return;
        }
        // A plain number keeps its exact value so the 2-decimal check still applies.
        let n: number | null;
        if (isAmountExpression(raw)) n = evaluateAmountExpression(raw);
        else n = /^\d*\.?\d*$/.test(raw.replace(/,/g, '').trim()) ? Number.parseFloat(raw.replace(/,/g, '')) : null;
        setAmount(n !== null && Number.isFinite(n) && n >= 0 ? n : '');
    };

    /** Replace a typed sum with its total once the person moves on. */
    const settleAmountText = () => {
        if (isAmountExpression(amountText) && amount !== '') setAmountText(String(amount));
    };

    const appendOperator = (op: string) => {
        const next = amountText.replace(/[+\-*/×÷−]\s*$/, '') + op;
        if (/\d/.test(next)) setAmountText(next);
        amountRef.current?.focus();
    };

    // Auto-advance logic
    const handleAmountSubmit = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && Number(amount) > 0 && isCentExact(Number(amount))) {
            e.preventDefault();
            settleAmountText();
            descRef.current?.focus();
        }
    };

    const handleDescriptionBlur = async () => {
        // Auto-suggest category from "What's this for?".
        // Default form tag is Food (TAGS[0]) — that is NOT a manual choice, so we still
        // classify. Only skip when the user picked a category themselves (or we're editing).
        // Always re-suggest for explicit "Other" so AI/keywords can upgrade it.
        const trimmed = description.trim();
        const shouldSuggest =
            trimmed.length > 3 &&
            (!tagManuallySet || tag === 'Other');
        if (shouldSuggest) {
            setIsSuggestingTag(true);
            try {
                const suggestedTag = await classifyDescription(trimmed);
                if (suggestedTag) setTag(suggestedTag as Tag);
            } finally {
                setIsSuggestingTag(false);
            }
        }
        if (activeStep === 'description') handleStepFocus('split');
    };

    // Split Handlers
    const handleParticipantToggle = (personId: string) => {
        setSplitParticipants(prev => {
            const newParticipants = prev.includes(personId) ? prev.filter(id => id !== personId) : [...prev, personId];
            if (splitMode !== 'equal') setCustomSplitValues(new Map()); // Reset custom values on participant change for simplicity
            return newParticipants;
        });
    };
    const handleCustomSplitChange = (personId: string, val: string) => {
        const n = parseFloat(val);
        const next = Number.isFinite(n) && n >= 0 ? n : 0;
        setCustomSplitValues(prev => new Map(prev).set(personId, next));
    };


    // Submit
    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();

        if (submitting) return;
        if (!isSplitValid || !isPayerValid || !description || !(Number(amount) > 0) || !isCentExact(Number(amount)) || !paidById || splitParticipants.length === 0) return;

        // Final categorize pass if user never blurred description / left default Food
        let finalTag = tag;
        const trimmedDesc = description.trim();
        if (trimmedDesc.length > 3 && (!tagManuallySet || finalTag === 'Other')) {
            try {
                const suggestedTag = await classifyDescription(trimmedDesc);
                if (suggestedTag) {
                    finalTag = suggestedTag as Tag;
                    setTag(finalTag);
                }
            } catch {
                // keep current tag
            }
        }

        const baseParticipants = splitParticipants.map(personId => ({
            personId,
            value: customSplitValues.get(personId) || 0,
        }));

        let participants: SplitParticipant[];
        if (splitMode === 'equal') {
            participants = splitParticipants.map(personId => ({ personId, value: 1 }));
        } else if (splitMode === 'shares') {
            participants = baseParticipants.map(p => ({ ...p, value: p.value }));
        } else {
            participants = baseParticipants;
        }

        // Handle Payers
        let payers: Payer[] | undefined = undefined;
        let finalPaidById = paidById;

        if (payerMode === 'multiple') {
            const activePayers: Payer[] = [];
            people.forEach(p => {
                const val = customPayerValues.get(p.id);
                if (val && val > 0) {
                    activePayers.push({ personId: p.id, amount: val });
                }
            });

            if (activePayers.length === 0) return; // Must have payers

            payers = activePayers;
            // Set primary payer for BC to the one who paid the most or first
            activePayers.sort((a, b) => b.amount - a.amount);
            finalPaidById = activePayers[0].personId;
        } else {
            if (!paidById) return;
            // Persist one payer for the full amount. An edit that changes only
            // the amount otherwise leaves the previous payers array in place.
            payers = [{ personId: paidById, amount: Number(amount) }];
        }

        // Cute Icons: append category emoji on create (replace any trailing emoji first)
        let finalDescription = trimmedDesc;
        if (enableCuteIcons && !transaction) {
            const icon = getIconForCategory(finalTag);
            // Strip trailing emoji so a stale icon cannot block the correct category icon
            const withoutTrailingEmoji = finalDescription
                .replace(/\s*[\p{Extended_Pictographic}\p{Emoji_Presentation}]\uFE0F?$/u, '')
                .trim();
            finalDescription = `${withoutTrailingEmoji} ${icon}`;
        }

        const transactionData: Omit<Transaction, 'id' | 'groupId'> = {
            description: finalDescription,
            amount: Number(amount),
            paidById: finalPaidById,
            payers,
            date,
            tag: finalTag,
            paymentSourceId,
            split: { mode: splitMode, participants },
            comment,
            type: transaction?.type ?? 'expense',
        };
        const fingerprint = JSON.stringify(transactionData);
        if (!submissionRef.current || submissionRef.current.fingerprint !== fingerprint) {
            submissionRef.current = {
                fingerprint,
                transactionId: randomId(),
            };
        }

        setSubmitting(true);
        try {
            await onSave(
                transactionData,
                transaction ? undefined : submissionRef.current.transactionId,
                transaction || !repeat ? undefined : repeat,
            );
        } finally {
            setSubmitting(false);
        }
    };

    const isPhone = useIsPhone();
    const sheetDrag = useDragControls();
    const startSheetDrag = (e: React.PointerEvent) => {
        if (isPhone) sheetDrag.start(e);
    };
    const onSheetDragEnd = (_e: unknown, info: PanInfo) => {
        if (shouldDismissSheet(info)) {
            haptics.light();
            onClose();
        }
    };

    if (!isOpen) return null;

    // --- Render ---

    return (
        <div className="fixed inset-0 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
            <motion.div
                className="absolute inset-0 bg-overlay/60"
                aria-hidden
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2 }}
            />
            <motion.div
                className="relative bg-background border border-border rounded-t-[28px] sm:rounded-3xl shadow-2xl w-full max-w-lg max-h-[95vh] flex flex-col overflow-hidden"
                initial={isPhone ? { y: '100%' } : { opacity: 0, scale: 0.96, y: 8 }}
                animate={isPhone ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
                transition={isPhone ? SHEET_SPRING : { duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
                drag={isPhone ? 'y' : false}
                dragControls={sheetDrag}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0.05, bottom: 0.9 }}
                onDragEnd={onSheetDragEnd}
            >
                {isPhone && (
                    <div className="flex justify-center pt-2.5 pb-1 touch-none cursor-grab" onPointerDown={startSheetDrag} aria-hidden>
                        <span className="h-1.5 w-10 rounded-full bg-muted-foreground/30" />
                    </div>
                )}

                {/* Header */}
                <div
                    className={`px-6 flex justify-between items-center ${isPhone ? 'pt-1 pb-3 touch-none' : 'py-4 border-b border-border'}`}
                    onPointerDown={startSheetDrag}
                >
                    <h2 className="text-xl font-bold text-foreground tracking-tight">{transaction ? 'Edit Expense' : 'Add Expense'}</h2>
                    <button onClick={onClose} onPointerDown={(e) => e.stopPropagation()} aria-label="Close" className="p-2 text-muted-foreground hover:text-foreground rounded-full bg-muted transition-colors">
                        <DeleteIcon className="w-5 h-5" />
                    </button>
                </div>

                {/* Body - Timeline */}
                <div className="flex-1 overflow-y-auto p-6 scroll-smooth">

                    {/* STEP 1: AMOUNT */}
                    <div className="flex group mb-2" onClick={() => handleStepFocus('amount')}>
                        <TimelineNode state={getStepState('amount')} />
                        <div className="flex-1 pb-8">
                            <label className={`block text-xs font-bold uppercase tracking-wider mb-1 transition-colors ${activeStep === 'amount' ? 'text-primary' : 'text-muted-foreground'}`}>Amount</label>
                            <div className="relative">
                                <span className={`absolute left-0 top-1/2 -translate-y-1/2 text-3xl font-light transition-colors ${activeStep === 'amount' ? 'text-primary' : 'text-muted-foreground'}`}>{moneyMark}</span>
                                <input
                                    ref={amountRef}
                                    type="text"
                                    inputMode="decimal"
                                    value={amountText}
                                    onChange={e => handleAmountTextChange(e.target.value)}
                                    onBlur={settleAmountText}
                                    onFocus={() => handleStepFocus('amount')}
                                    onKeyDown={handleAmountSubmit}
                                    className="w-full bg-transparent text-5xl font-bold p-0 pl-10 border-none focus:ring-0 placeholder:text-muted-foreground outline-none text-foreground transition-all"
                                    placeholder="0"
                                    aria-label="Amount"
                                    autoFocus
                                />
                            </div>
                            {isAmountExpression(amountText) && amount !== '' && (
                                <p className="mt-1 text-sm text-muted-foreground tabular-nums" aria-live="polite">= {moneyMark}{Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</p>
                            )}
                            {activeStep === 'amount' && (
                                <div className="mt-2 flex gap-2" aria-label="Calculator">
                                    {[['+', 'Add'], ['−', 'Subtract'], ['×', 'Multiply'], ['÷', 'Divide']].map(([op, label]) => (
                                        <button
                                            key={op}
                                            type="button"
                                            aria-label={label}
                                            onMouseDown={e => e.preventDefault()}
                                            onClick={e => { e.stopPropagation(); appendOperator(op); }}
                                            className="h-9 w-11 rounded-md border border-border bg-muted text-lg text-foreground hover:bg-muted/70"
                                        >
                                            {op}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {amount !== '' && !isAmountExpression(amountText) && !isCentExact(Number(amount)) && (
                                <p className="mt-1 text-xs text-destructive">Use no more than 2 decimal places.</p>
                            )}
                        </div>
                    </div>

                    {/* STEP 2: DESCRIPTION */}
                    <div className="flex group mb-2" onClick={() => handleStepFocus('description')}>
                        <TimelineNode state={getStepState('description')} />
                        <div className="flex-1 pb-8">
                            <div className="flex justify-between items-center mb-1">
                                <label className={`block text-xs font-bold uppercase tracking-wider transition-colors ${activeStep === 'description' ? 'text-primary' : 'text-muted-foreground'}`}>What's this for?</label>
                                {isSuggestingTag && (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-primary font-medium">
                                        <Spinner className="h-3 w-3" />
                                        Suggesting
                                    </span>
                                )}
                            </div>
                            <input
                                ref={descRef}
                                type="text"
                                value={description}
                                onChange={e => setDescription(e.target.value)}
                                onFocus={() => handleStepFocus('description')}
                                onBlur={handleDescriptionBlur}
                                className={`w-full bg-muted/40 text-lg rounded-xl p-3 border transition-all text-foreground ${activeStep === 'description' ? 'border-primary ring-1 ring-primary/50' : 'border-border'}`}
                                placeholder="e.g. Train Tickets, Dinner..."
                            />
                            <p className="mt-1 text-[10px] text-muted-foreground">
                                Category is filled automatically from keywords or free AI (Gemini) when configured.
                            </p>
                        </div>
                    </div>

                    {/* STEP 3: PAID BY */}
                    <div className="flex group mb-2" onClick={() => handleStepFocus('paidBy')}>
                        <TimelineNode state={getStepState('paidBy')} />
                        <div className="flex-1 pb-8">
                            <div className="flex justify-between items-center mb-2">
                                <label className={`block text-xs font-bold uppercase tracking-wider transition-colors ${activeStep === 'paidBy' ? 'text-primary' : 'text-muted-foreground'}`}>Who Paid?</label>
                                <ButtonGroup>
                                    <ButtonGroupItem
                                        active={payerMode === 'single'}
                                        className="h-7 px-2 text-[10px] uppercase tracking-wide"
                                        onClick={(e) => { e.stopPropagation(); setPayerMode('single'); handleStepFocus('paidBy'); }}
                                    >
                                        Single
                                    </ButtonGroupItem>
                                    <ButtonGroupItem
                                        active={payerMode === 'multiple'}
                                        className="h-7 px-2 text-[10px] uppercase tracking-wide"
                                        onClick={(e) => { e.stopPropagation(); setPayerMode('multiple'); handleStepFocus('paidBy'); }}
                                    >
                                        Multiple
                                    </ButtonGroupItem>
                                </ButtonGroup>
                            </div>

                            <div className={`bg-overlay/20 rounded-xl p-3 border transition-all overflow-hidden ${activeStep === 'paidBy' ? 'border-primary/50' : 'border-border'}`}>
                                {payerMode === 'single' ? (
                                    <div className="grid grid-cols-2 gap-2">
                                        {people.map(p => {
                                            const isSelected = paidById === p.id;
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => { setPaidById(p.id); handleStepFocus('split'); }}
                                                    className={`flex items-center gap-2 p-2 min-h-[2.75rem] max-h-[2.75rem] overflow-hidden rounded-lg border transition-all ${isSelected ? 'bg-primary/20 border-primary ring-1 ring-primary/50' : 'bg-card/50 border-transparent hover:bg-foreground/5 text-muted-foreground'}`}
                                                >
                                                    <Avatar person={p} size="sm" />
                                                    <span className={`min-w-0 flex-1 text-left text-xs font-medium truncate ${isSelected ? 'text-foreground' : ''}`}>{p.name}</span>
                                                    {isSelected && <CheckIcon className="w-3 h-3 shrink-0 text-primary" />}
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        <div className={`text-[10px] font-bold uppercase tracking-tight mb-2 ${isPayerValid ? 'text-success' : 'text-destructive'}`}>
                                            {isPayerValid ? `Total: ${moneyMark}${payersTotal.toFixed(2)}` : payerValidationReason || 'Total must match amount'}
                                        </div>
                                        {people.map(p => {
                                            const val = customPayerValues.get(p.id) || 0;
                                            return (
                                                <div key={p.id} className="flex items-center gap-3 p-2 min-h-[2.75rem] overflow-hidden rounded-lg bg-foreground/5 border border-transparent">
                                                    <Avatar person={p} size="sm" />
                                                    <span className="min-w-0 flex-1 text-xs text-muted-foreground truncate">{p.name}</span>
                                                    <div className="relative w-24 shrink-0">
                                                        <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground pointer-events-none">{moneyMark}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="0.01"
                                                            value={val || ''}
                                                            placeholder="0"
                                                            onChange={e => {
                                                                const n = parseFloat(e.target.value);
                                                                const v = Number.isFinite(n) && n >= 0 ? n : 0;
                                                                setCustomPayerValues(prev => new Map(prev).set(p.id, v));
                                                            }}
                                                            className="w-full bg-overlay/40 text-right text-xs text-foreground rounded p-1 pl-4 border border-border focus:border-ring outline-none"
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* STEP 4: SPLIT */}
                    <div className="flex group mb-2" onClick={() => handleStepFocus('split')}>
                        <TimelineNode state={getStepState('split')} />
                        <div className="flex-1 pb-8">
                            <div className="flex justify-between items-center mb-2">
                                <label className={`block text-xs font-bold uppercase tracking-wider transition-colors ${activeStep === 'split' ? 'text-primary' : 'text-muted-foreground'}`}>Split With</label>
                                {!isSplitValid && amount && touchedSteps.has('split') && (
                                    <span className="text-xs font-bold text-destructive animate-pulse">{validationReason}</span>
                                )}
                                {isSplitValid && splitMode === 'unequal' && amount && (
                                    <span className="text-xs font-medium text-success">All allocated</span>
                                )}
                            </div>

                            <div className={`bg-overlay/20 rounded-xl p-3 border transition-all overflow-hidden ${activeStep === 'split' ? 'border-primary/50' : 'border-border'}`}>
                                {/* Mode Selector */}
                                <ButtonGroup className="mb-4 flex-wrap">
                                    {splitModes.map(mode => (
                                        <ButtonGroupItem
                                            key={mode.id}
                                            active={splitMode === mode.id}
                                            className="h-8 px-2.5 text-[10px] uppercase tracking-wide"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (mode.id !== splitMode) {
                                                    setSplitMode(mode.id);
                                                    setCustomSplitValues(new Map());
                                                }
                                                handleStepFocus('split');
                                            }}
                                        >
                                            {mode.label}
                                        </ButtonGroupItem>
                                    ))}
                                </ButtonGroup>

                                {/* Participants & Inputs */}
                                <div className="space-y-1.5">
                                    {people.map(p => {
                                        const isSelected = splitParticipants.includes(p.id);
                                        const showInput = splitMode !== 'equal';
                                        const inputValue = customSplitValues.get(p.id);
                                        const displayValue =
                                            inputValue === undefined || inputValue === 0 ? '' : String(inputValue);

                                        return (
                                            <div
                                                key={p.id}
                                                className={`flex items-center gap-2 p-2 min-h-[2.75rem] max-h-[2.75rem] overflow-hidden rounded-lg transition-colors cursor-pointer ${isSelected ? 'bg-primary/20' : 'hover:bg-foreground/5'}`}
                                                onClick={() => handleParticipantToggle(p.id)}
                                            >
                                                {/* Checkbox (Visual) */}
                                                <div className={`w-4 h-4 shrink-0 rounded flex items-center justify-center border transition-colors ${isSelected ? 'bg-primary border-primary' : 'border-border'}`}>
                                                    {isSelected && <CheckIcon className="w-2.5 h-2.5 text-foreground" />}
                                                </div>

                                                <Avatar person={p} size="sm" />
                                                <span className={`min-w-0 flex-1 text-xs font-medium truncate ${isSelected ? 'text-foreground' : 'text-muted-foreground'}`}>{p.name}</span>

                                                {/* Split by shares: show this person's amount of the total */}
                                                {splitMode === 'shares' && isSelected && (
                                                    <span
                                                        data-testid={`share-amount-${p.id}`}
                                                        className="shrink-0 text-right text-[11px] tabular-nums text-muted-foreground"
                                                    >
                                                        {moneyMark}{(shareAmounts.get(p.id) ?? 0).toFixed(2)}
                                                    </span>
                                                )}

                                                {/* Inline Input for Advanced Splits */}
                                                {showInput && isSelected && (
                                                    <div className="relative w-24 shrink-0">
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            min="0"
                                                            step={splitMode === 'shares' ? '1' : '0.01'}
                                                            value={displayValue}
                                                            onChange={e => handleCustomSplitChange(p.id, e.target.value)}
                                                            onClick={e => e.stopPropagation()}
                                                            className={`w-full bg-overlay/40 text-right text-xs text-foreground rounded p-1 border border-border focus:border-ring outline-none ${splitMode === 'percentage' ? 'pr-5' : ''}`}
                                                            placeholder={splitMode === 'shares' ? '1' : '0'}
                                                        />
                                                        {splitMode === 'percentage' && (
                                                            <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground pointer-events-none">
                                                                %
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* STEP 5: DETAILS (Category + Date) */}
                    <div className="flex group mb-2">
                        {/* Shared Node based on composite state */}
                        <TimelineNode state={
                            (activeStep === 'category' || activeStep === 'date') ? 'active' :
                                (tag && date) ? 'completed' : 'idle'
                        } />

                        <div className="flex-1 pb-8 grid grid-cols-2 gap-4">
                            {/* Category */}
                            <div onClick={() => handleStepFocus('category')}>
                                <div className="flex justify-between mb-1">
                                    <label className={`block text-[10px] font-bold uppercase tracking-wider ${activeStep === 'category' ? 'text-primary' : 'text-muted-foreground'}`}>Category</label>
                                    {isSuggestingTag && <span className="text-[10px] text-primary animate-pulse">AI suggestion...</span>}
                                </div>
                                <select
                                    value={tag}
                                    onChange={e => {
                                        setTag(e.target.value as Tag);
                                        setTagManuallySet(true);
                                        handleStepFocus('category');
                                    }}
                                    className={`w-full bg-overlay/20 text-xs rounded-xl p-2.5 border transition-all appearance-none ${activeStep === 'category' ? 'border-primary' : 'border-border'}`}
                                >
                                    {TAGS.map(t => <option key={t} value={t} className="bg-background text-foreground">{t}</option>)}
                                </select>
                            </div>

                            {/* Date */}
                            <div onClick={() => handleStepFocus('date')}>
                                <label className={`block text-[10px] font-bold uppercase tracking-wider mb-1 ${activeStep === 'date' ? 'text-primary' : 'text-muted-foreground'}`}>Date</label>
                                <button
                                    type="button"
                                    onClick={() => { setIsCalendarOpen(true); handleStepFocus('date'); }}
                                    className={`w-full text-left bg-overlay/20 text-xs rounded-xl p-2.5 border transition-all flex justify-between items-center ${activeStep === 'date' ? 'border-primary' : 'border-border text-muted-foreground'}`}
                                >
                                    <span className="truncate">{new Date(date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
                                    <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0 ml-1" />
                                </button>
                            </div>

                            {/* Repeat (new expenses only) */}
                            {!transaction && (
                                <div className="col-span-2">
                                    <label htmlFor="expense-repeat" className="block text-[10px] font-bold uppercase tracking-wider mb-1 text-muted-foreground">Repeat</label>
                                    <select
                                        id="expense-repeat"
                                        value={repeat}
                                        onChange={e => setRepeat(e.target.value as RecurringFrequency | '')}
                                        className="w-full bg-overlay/20 text-xs rounded-xl p-2.5 border border-border transition-all appearance-none"
                                    >
                                        <option value="" className="bg-background text-foreground">Doesn't repeat</option>
                                        {REPEAT_OPTIONS.map(o => (
                                            <option key={o.value} value={o.value} className="bg-background text-foreground">{o.label}</option>
                                        ))}
                                    </select>
                                    {repeat && (
                                        <p className="mt-1 text-[11px] text-muted-foreground">
                                            Added again on {shortDay(nextRepeatDate(date, repeat))}, then {REPEAT_OPTIONS.find(o => o.value === repeat)?.label.toLowerCase()}.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* STEP 6: ADVANCED (Last Node) */}
                    <div className="flex group mb-2" onClick={() => handleStepFocus('advanced')}>
                        <TimelineNode state={activeStep === 'advanced' ? 'active' : 'idle'} isLast={true} />
                        <div className="flex-1">
                            <div
                                className="flex items-center gap-2 cursor-pointer mb-4"
                                onClick={() => handleStepFocus('advanced')}
                            >
                                <label className={`cursor-pointer text-xs font-bold uppercase tracking-wider transition-colors ${activeStep === 'advanced' ? 'text-primary' : 'text-muted-foreground'}`}>Advanced Options</label>
                                <ChevronRightIcon className={`w-4 h-4 text-muted-foreground transition-transform ${activeStep === 'advanced' ? 'rotate-90' : ''}`} />
                            </div>

                            {activeStep === 'advanced' && (
                                <div className="space-y-4 animate-in slide-in-from-top-2">
                                    <div>
                                        <label className="block text-xs text-muted-foreground mb-1">Note / Comment</label>
                                        <textarea
                                            value={comment}
                                            onChange={e => setComment(e.target.value)}
                                            className="w-full bg-overlay/20 text-sm rounded-xl p-3 border border-border focus:border-ring outline-none"
                                            rows={2}
                                            placeholder="Details..."
                                        />
                                    </div>
                                    <PaymentMethodPicker
                                        paymentSources={paymentSources}
                                        paymentSourceId={paymentSourceId}
                                        menuOpen={paymentMenuOpen}
                                        onToggleMenu={() => setPaymentMenuOpen((open) => !open)}
                                        onSelect={(id) => {
                                            setPaymentSourceId(id);
                                            setPaymentMenuOpen(false);
                                        }}
                                        onAddUpi={() => {
                                            setPaymentMenuOpen(false);
                                            onAddNewPaymentSource('UPI');
                                        }}
                                        onAddOther={() => {
                                            setPaymentMenuOpen(false);
                                            onAddNewPaymentSource();
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    </div>

                </div>

                {/* Footer */}
                <div className="p-4 border-t border-border bg-background flex justify-between items-center z-20 safe-area-bottom">
                    <div className="text-sm">
                        {amount && paidById === currentUserId ? (
                            <span className="text-muted-foreground">You paid <span className="text-foreground font-bold">{moneyMark}{Number(amount).toFixed(2)}</span></span>
                        ) : (
                            <span className="text-muted-foreground italic">Draft Expense</span>
                        )}
                    </div>
                    <ButtonGroup>
                        <ButtonGroupItem onClick={onClose} disabled={submitting} className="h-10 px-4">
                            Cancel
                        </ButtonGroupItem>
                        <ButtonGroupItem
                            onClick={() => handleSubmit()}
                            disabled={!isSplitValid || !isPayerValid || !description || !amount || submitting}
                            className="h-10 px-5 !bg-primary !text-primary-foreground !border-primary font-semibold"
                        >
                            {submitting ? <Spinner /> : 'Save'}
                        </ButtonGroupItem>
                    </ButtonGroup>
                </div>

            </motion.div>
            <CalendarModal isOpen={isCalendarOpen} onClose={() => setIsCalendarOpen(false)} selectedDate={date} onDateSelect={(d) => { setDate(d); setIsCalendarOpen(false); }} />
        </div>
    );
};

function sourceLabel(source: PaymentSource): string {
    if (source.type === 'UPI') return `UPI - ${source.name}`;
    if (source.type === 'Cash') return 'Cash';
    return source.name;
}

function PaymentMethodPicker({
    paymentSources,
    paymentSourceId,
    menuOpen,
    onToggleMenu,
    onSelect,
    onAddUpi,
    onAddOther,
}: {
    paymentSources: PaymentSource[];
    paymentSourceId?: string;
    menuOpen: boolean;
    onToggleMenu: () => void;
    onSelect: (id: string | undefined) => void;
    onAddUpi: () => void;
    onAddOther: () => void;
}) {
    const active = paymentSources.filter((source) => source.isActive !== false);
    const cash = active.find((source) => source.type === 'Cash');
    const named = active.filter((source) => source.type !== 'Cash');
    const selected = active.find((source) => source.id === paymentSourceId);

    const row = (text: string, onClick: () => void, activeRow = false) => (
        <button type="button" onClick={onClick} className={`w-full text-left px-3 py-2.5 text-sm ${activeRow ? 'bg-primary/15 text-foreground' : 'text-foreground hover:bg-muted'}`}>
            {text}
        </button>
    );

    return (
        <div className="relative">
            <label className="block text-xs text-muted-foreground mb-1">Payment Method</label>
            <button type="button" onClick={onToggleMenu} className="w-full bg-overlay/20 text-sm rounded-xl p-3 border border-border text-left flex justify-between items-center">
                <span>{selected ? sourceLabel(selected) : 'None'}</span>
                <ChevronRightIcon className={`w-4 h-4 text-muted-foreground transition-transform ${menuOpen ? 'rotate-90' : ''}`} />
            </button>
            {menuOpen && (
                <div className="absolute z-30 mt-1 w-full rounded-xl border border-border bg-card shadow-xl overflow-hidden">
                    {row('None', () => onSelect(undefined), !paymentSourceId)}
                    {cash && row('Cash', () => onSelect(cash.id), paymentSourceId === cash.id)}
                    {named.map((source) => row(sourceLabel(source), () => onSelect(source.id), paymentSourceId === source.id))}
                    <button type="button" onClick={onAddUpi} className="w-full text-left px-3 py-2.5 text-sm text-primary font-semibold hover:bg-muted">+ Add UPI account</button>
                    <button type="button" onClick={onAddOther} className="w-full text-left px-3 py-2.5 text-sm text-primary font-semibold hover:bg-muted">+ Add card or other</button>
                </div>
            )}
        </div>
    );
}

export default TransactionFormModal;
