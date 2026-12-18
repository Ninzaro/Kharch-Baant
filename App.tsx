import React, { useState, useEffect, useRef, Suspense } from 'react';
import * as Sentry from '@sentry/react';
import { toast } from 'sonner';
import { haptics } from './lib/haptics';
import { Group, Transaction, Person, PaymentSource, RecurringFrequency } from './types';
import { frequencyPhrase } from './utils/recurring';
import * as api from './services/apiService';
import { calculateGroupBalances } from './utils/calculations';
import GroupList from './components/GroupList';
import GroupView from './components/GroupView';
import HomeScreen from './components/HomeScreen';
import ModalShell from './components/ModalShell';
import BaseModal from './components/BaseModal';
import { preloadComponent } from './utils/preload';
import { deleteGroup, validateInvite, acceptInvite } from './services/supabaseApiService';
import { assertSupabaseEnvironment } from './services/apiService';
import { SettingsIcon } from './components/icons/Icons';
import { useAuth } from './contexts/SupabaseAuthContext';
import { UserMenu } from './components/auth/UserMenu';
import InvitePage from './components/invite/InvitePage';
import JoinGroupModal from './components/invite/JoinGroupModal';
import { RealtimeStatus } from './components/RealtimeStatus';

// Lazy-loaded modals — never needed at startup
const TransactionFormModal = React.lazy(() => import('./components/TransactionFormModal'));
const GroupFormModal = React.lazy(() => import('./components/GroupFormModal'));
const ConfirmDeleteModal = React.lazy(() => import('./components/ConfirmDeleteModal'));
const PaymentSourceFormModal = React.lazy(() => import('./components/PaymentSourceFormModal'));
const PaymentSourceManageModal = React.lazy(() => import('./components/PaymentSourceManageModal'));
const SettleUpModal = React.lazy(() => import('./components/SettleUpModal'));
const LeaveGroupModal = React.lazy(() => import('./components/LeaveGroupModal'));
const AddActionModal = React.lazy(() => import('./components/AddActionModal'));
const SettingsModal = React.lazy(() => import('./components/SettingsModal'));
const TransactionDetailModal = React.lazy(() => import('./components/TransactionDetailModal'));

// Preload factories (stable references — defined once at module scope)
const preloadTransactionForm = () => preloadComponent(() => import('./components/TransactionFormModal'));
const preloadGroupForm = () => preloadComponent(() => import('./components/GroupFormModal'));
const preloadSettleUp = () => preloadComponent(() => import('./components/SettleUpModal'));
const preloadSettings = () => preloadComponent(() => import('./components/SettingsModal'));
import { useGroupsQuery, useTransactionsQuery, usePaymentSourcesQuery, usePeopleQuery, useRealtimeGroupsBridge, useRealtimeTransactionsBridge, useRealtimePaymentSourcesBridge, useRealtimePeopleBridge, useRealtimeGroupMembersBridge, qk } from './services/queries';
import { useQueryClient } from '@tanstack/react-query';
import { useAppStore } from './store/appStore';
import { useBackButton } from './hooks/useBackButton';
import { resumeAfterBackground } from './lib/resumeSync';
import {
    enqueueWrite,
    isQueuedNetworkError,
    offlineSavedMessage,
    overlayPendingTransactions,
    withSyncTimeout,
} from './lib/outbox';
import { isClerkTokenError } from './lib/supabase';
import { writeSnapshot } from './lib/savedSnapshot';
import AuthFailureScreen from './components/auth/AuthFailureScreen';

const App: React.FC = () => {
    if (import.meta.env.DEV) {
        assertSupabaseEnvironment();
    }

    const { user, person, isSyncing, signOut, isPreview } = useAuth();
    const currentUserId = person?.id || '';
    // While saved groups are shown before sign-in finishes, nothing is fetched
    // or subscribed; the saved copy is read from the cache as-is.
    const liveId = isPreview ? undefined : person?.id;

    const qc = useQueryClient();
    const groupsQuery = useGroupsQuery(person?.id, !isPreview);
    const transactionsQuery = useTransactionsQuery(person?.id, !isPreview);
    const paymentSourcesQuery = usePaymentSourcesQuery(person?.id, !isPreview);
    const peopleQuery = usePeopleQuery(person?.id, !isPreview);
    const { data: groups = [], isLoading: groupsLoading } = groupsQuery;
    const { data: transactions = [], isLoading: txLoading } = transactionsQuery;
    const { data: paymentSources = [] } = paymentSourcesQuery;
    const { data: people = [] } = peopleQuery;
    const authQueryError = [
        groupsQuery.error,
        transactionsQuery.error,
        paymentSourcesQuery.error,
        peopleQuery.error,
    ].find(isClerkTokenError);

    useEffect(() => {
        if (authQueryError) Sentry.captureException(authQueryError);
    }, [authQueryError]);

    // Saved groups first: keep a copy of fresh home data on this device for
    // the next open. Seeded (not yet refreshed) data has dataUpdatedAt 1 and
    // is never written back.
    const isFresh = (q: { isSuccess: boolean; dataUpdatedAt: number }) => q.isSuccess && q.dataUpdatedAt > 1;
    useEffect(() => {
        if (isPreview || !user?.id || !person || !isFresh(groupsQuery) || !isFresh(transactionsQuery)) return;
        const timer = setTimeout(() => {
            writeSnapshot({
                clerkUserId: user.id,
                person,
                savedAt: Date.now(),
                data: {
                    groups: groupsQuery.data,
                    transactions: transactionsQuery.data,
                    paymentSources: isFresh(paymentSourcesQuery) ? paymentSourcesQuery.data : undefined,
                    people: isFresh(peopleQuery) ? peopleQuery.data : undefined,
                },
            });
        }, 1000);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPreview, user?.id, person, groupsQuery.data, transactionsQuery.data, paymentSourcesQuery.data, peopleQuery.data]);
    const showUpdating = isPreview || (groupsQuery.isFetching && groupsQuery.dataUpdatedAt === 1);

    // Identify the user in Sentry so error reports show who was affected
    useEffect(() => {
      if (person) {
        Sentry.setUser({ id: person.id });
      } else {
        Sentry.setUser(null);
      }
    }, [person?.id]);

    // Preload the three most-used modals when the browser is idle
    useEffect(() => {
        if (!('requestIdleCallback' in window)) return;
        const id = requestIdleCallback(() => {
            preloadTransactionForm();
            preloadGroupForm();
            preloadSettleUp();
        });
        return () => cancelIdleCallback(id);
    }, []);

    useEffect(() => {
        const onResume = () => {
            if (document.visibilityState !== 'visible') return;
            void resumeAfterBackground();
        };
        document.addEventListener('visibilitychange', onResume);
        window.addEventListener('online', onResume);
        return () => {
            document.removeEventListener('visibilitychange', onResume);
            window.removeEventListener('online', onResume);
        };
    }, []);

    // Realtime bridges
    useRealtimeGroupsBridge(liveId);
    useRealtimeTransactionsBridge(liveId);
    useRealtimePaymentSourcesBridge(liveId);
    useRealtimePeopleBridge(liveId);
    useRealtimeGroupMembersBridge(liveId);
    const activeGroups = React.useMemo(() => groups.filter(g => !g.isArchived), [groups]);
    // Moved to TanStack Query: transactions, people, paymentSources
    const [isLoading, setIsLoading] = useState(true);
    const selectedGroupId = useAppStore(s => s.selectedGroupId);
    const setSelectedGroupId = useAppStore(s => s.setSelectedGroupId);
    const theme = useAppStore(s => s.theme);
    const setTheme = useAppStore(s => s.setTheme);

    // Apply theme to document; also react to OS preference changes in 'system' mode
    useEffect(() => {
        const root = window.document.documentElement;
        const mq = window.matchMedia('(prefers-color-scheme: dark)');

        const apply = () => {
            const isDark =
                theme === 'dark' ||
                (theme === 'system' && mq.matches);
            root.classList.toggle('dark', isDark);
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#111114' : '#FAF8F4');
        };

        apply();

        if (theme === 'system') {
            mq.addEventListener('change', apply);
            return () => mq.removeEventListener('change', apply);
        }
    }, [theme]);
    const [isTransactionModalOpen, setIsTransactionModalOpen] = useState(false);
    const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
    const [isConfirmDeleteModalOpen, setIsConfirmDeleteModalOpen] = useState(false);
    const [isConfirmLeaveModalOpen, setIsConfirmLeaveModalOpen] = useState(false);
    const [isAddActionModalOpen, setIsAddActionModalOpen] = useState(false);
    const [isPaymentSourceModalOpen, setIsPaymentSourceModalOpen] = useState(false);
    const [paymentSourceDraftType, setPaymentSourceDraftType] = useState<PaymentSource['type'] | undefined>(undefined);
    const [lastAddedPaymentSourceId, setLastAddedPaymentSourceId] = useState<string | undefined>(undefined);
    const [isPaymentSourceManageOpen, setIsPaymentSourceManageOpen] = useState(false);
    const [isSettleUpOpen, setIsSettleUpOpen] = useState(false);
    const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
    const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
    // An expense to copy into a new one ("Add again").
    const [duplicateFrom, setDuplicateFrom] = useState<Transaction | null>(null);
    useEffect(() => {
        if (!isTransactionModalOpen) setDuplicateFrom(null);
    }, [isTransactionModalOpen]);
    const [editingGroup, setEditingGroup] = useState<Group | null>(null);
    const [isProcessingGroupAction, setIsProcessingGroupAction] = useState(false);
    const [isTransactionDetailOpen, setIsTransactionDetailOpen] = useState(false);
    const [selectedTransactionForDetail, setSelectedTransactionForDetail] = useState<Transaction | null>(null);
    const [defaultSettlePayer, setDefaultSettlePayer] = useState<string | undefined>(undefined);
    const [defaultSettleReceiver, setDefaultSettleReceiver] = useState<string | undefined>(undefined);
    const [defaultSettleAmount, setDefaultSettleAmount] = useState<number | undefined>(undefined);


    const groupBalances = React.useMemo(() => {
        if (!selectedGroupId) return {};
        const groupTxs = transactions.filter(t => t.groupId === selectedGroupId);
        return Object.fromEntries(calculateGroupBalances(groupTxs));
    }, [transactions, selectedGroupId]);

    const selectedGroupTxCount = selectedGroupId
        ? transactions.filter(t => t.groupId === selectedGroupId).length
        : 0;
    // Empty cache must not look settled. Empty group (0 txs after load) may delete.
    const allSettled =
        !txLoading &&
        (selectedGroupTxCount === 0 ||
            Object.values(groupBalances ?? {}).every(b => typeof b === 'number' && Math.abs(b) < 0.01));
    const userSettled = currentUserId && Math.abs((groupBalances?.[currentUserId] ?? 0)) < 0.01;
    // The join screen for an invite link. Nothing joins until the joiner chooses.
    const [joinPrompt, setJoinPrompt] = useState<{
        token: string;
        personId: string;
        groupName: string;
        ownerName?: string;
        seats: { id: string; name: string }[];
        seatName?: string;
        approvalRequired?: boolean;
    } | null>(null);
    const [pendingDeleteTransaction, setPendingDeleteTransaction] = useState<Transaction | null>(null);
    const [isDeletingTransaction, setIsDeletingTransaction] = useState(false);
    const [pendingDeletePaymentSource, setPendingDeletePaymentSource] = useState<PaymentSource | null>(null);
    const [isDeletingPaymentSource, setIsDeletingPaymentSource] = useState(false);

    const paymentSourceUsageCounts = React.useMemo(() => {
        const counts: Record<string, number> = {};
        transactions.forEach(t => {
            if (t.paymentSourceId) {
                counts[t.paymentSourceId] = (counts[t.paymentSourceId] || 0) + 1;
            }
        });
        return counts;
    }, [transactions]);

    const paymentSourceLastUsed = React.useMemo(() => {
        const last: Record<string, string> = {};
        transactions.forEach(t => {
            if (t.paymentSourceId) {
                const prev = last[t.paymentSourceId];
                if (!prev || prev < t.date) {
                    last[t.paymentSourceId] = t.date; // dates are YYYY-MM-DD so lexical compare works
                }
            }
        });
        return last;
    }, [transactions]);

    useBackButton(() => {
        if (isTransactionDetailOpen) { setIsTransactionDetailOpen(false); return true; }
        if (isTransactionModalOpen) { setIsTransactionModalOpen(false); return true; }
        if (isGroupModalOpen) { setIsGroupModalOpen(false); return true; }
        if (isAddActionModalOpen) { setIsAddActionModalOpen(false); return true; }
        if (isPaymentSourceModalOpen) { setIsPaymentSourceModalOpen(false); return true; }
        if (isPaymentSourceManageOpen) { setIsPaymentSourceManageOpen(false); return true; }
        if (isSettleUpOpen) { setIsSettleUpOpen(false); return true; }
        if (isSettingsModalOpen) { setIsSettingsModalOpen(false); return true; }
        if (pendingDeleteTransaction) { setPendingDeleteTransaction(null); return true; }
        if (pendingDeletePaymentSource) { setPendingDeletePaymentSource(null); return true; }
        
        // If no modal but a group is selected, go back to home screen
        if (selectedGroupId) {
            setSelectedGroupId(null);
            return true;
        }
        
        return false;
    });

    // Add repeating expenses that have come due, once per group per session.
    const postedRecurringGroups = useRef(new Set<string>());
    useEffect(() => {
        if (!currentUserId) return;
        const due = groups.filter(g => !g.isArchived && !postedRecurringGroups.current.has(g.id));
        if (due.length === 0) return;
        due.forEach(g => postedRecurringGroups.current.add(g.id));
        void Promise.all(due.map(g =>
            api.postDueRecurringExpenses(g.id)
                .then(added => ({ groupId: g.id, added }))
                .catch((error) => {
                    console.warn('Could not add repeating expenses', error);
                    return { groupId: g.id, added: 0 };
                })
        )).then(results => {
            const changed = results.filter(r => r.added > 0);
            if (changed.length === 0) return;
            void qc.invalidateQueries({ queryKey: qk.transactions(currentUserId) });
            changed.forEach(r => void qc.invalidateQueries({ queryKey: qk.recurringExpenses(r.groupId) }));
        });
    }, [groups, currentUserId, qc]);

    // Ensure selected group remains valid across reloads/user switches
    useEffect(() => {
        // If user logs out, clear selection
        if (!person && selectedGroupId) {
            setSelectedGroupId(null);
            return;
        }
        // If persisted selection isn't in current groups (e.g., removed/left), clear it
        if (selectedGroupId && groups.length > 0 && !groups.some(g => g.id === selectedGroupId)) {
            setSelectedGroupId(null);
        }
    }, [person, groups, selectedGroupId, setSelectedGroupId]);

    // Handle invite acceptance
    const handleInviteAcceptance = async (inviteToken: string, personId: string) => {
        try {
            const validation = await validateInvite(inviteToken);

            if (!validation.isValid) {
                toast.error(`Invite link is invalid: ${validation.error}`);
                window.history.replaceState({}, '', '/'); // Clear URL
                return;
            }

            // Already in the group through a plain link: just open it.
            const alreadyMember = !!validation.group && groups.some(g => g.id === validation.group?.id);
            if (alreadyMember && !validation.seatName) {
                window.history.replaceState({}, '', '/');
                window.dispatchEvent(new Event('kb-invite-cleared'));
                if (validation.group?.id) setSelectedGroupId(validation.group.id);
                toast.success(`You're already in "${validation.group?.name}".`);
                return;
            }

            // Every link opens the join screen; nothing joins until the joiner chooses.
            setJoinPrompt({
                token: inviteToken,
                personId,
                groupName: validation.group?.name || 'this group',
                ownerName: validation.ownerName,
                seats: validation.openSeats ?? [],
                seatName: validation.seatName,
                approvalRequired: validation.group?.approveNewMembers,
            });
        } catch (error) {
            console.error('❌ Error handling invite:', error);
            toast.error(`Failed to process invite: ${error.message || error}`);
            window.history.replaceState({}, '', '/');
        }
    };

    const finishInviteAcceptance = async (inviteToken: string, personId: string, seatId?: string) => {
        try {
            const result = await acceptInvite({
                inviteToken,
                personId,
                seatId,
            });

            if (result.success && result.pending) {
                window.history.replaceState({}, '', '/');
                const groupLabel = result.group?.name || 'the group';
                const why = result.pendingReason === 'removed'
                    ? `You were removed from "${groupLabel}" earlier, so the owner needs to approve you.`
                    : `Request sent. You'll see "${groupLabel}" once the group owner approves.`;
                toast.success(why, { duration: 6000 });
            } else if (result.success) {
                // Clear the invite URL
                window.history.replaceState({}, '', '/');

                // Refresh groups to include the new one
                await qc.invalidateQueries({ queryKey: qk.groups(personId) });
                await qc.invalidateQueries({ queryKey: qk.people(personId) });

                // Select the newly joined group
                if (result.group?.id) {
                    setSelectedGroupId(result.group.id);
                }

                toast.success(`Successfully joined group "${result.group?.name}"!`);
            } else {
                toast.error(`Failed to join group: ${result.error}`);
                window.history.replaceState({}, '', '/');
                window.dispatchEvent(new Event('kb-invite-cleared'));
            }
        } catch (error) {
            console.error('❌ Error handling invite:', error);
            toast.error(`Failed to process invite: ${error.message || error}`);
            window.history.replaceState({}, '', '/');
        }
    };



    useEffect(() => {
        const fetchData = async () => {
            if (!person) {
                setIsLoading(false);
                return;
            }
            setIsLoading(true);
            try {
                // Data now fetched via TanStack Query hooks. Only handle invite acceptance here.

                const urlPath = window.location.pathname;
                const inviteMatch = urlPath.match(/^\/invite\/(.+)$/);
                let inviteToken: string | null = inviteMatch ? inviteMatch[1] : localStorage.getItem('pendingInviteToken');

                if (inviteToken) {
                    localStorage.removeItem('pendingInviteToken');
                    await handleInviteAcceptance(inviteToken, person.id);
                }
            } catch (error) {
                console.error("Failed to fetch initial data", error);
                toast.error(`Error loading data: ${error?.message || error}`);
            } finally {
                setIsLoading(false);
            }
        };

        if (user && !isSyncing) {
            fetchData();
        } else if (!user) {
            setIsLoading(false);
            // Query caches will clear based on person context
        }
    }, [user, person, isSyncing]);

    // Tell a joiner once when the group owner declined their request.
    useEffect(() => {
        if (!person?.id || isSyncing) return;
        let cancelled = false;
        (async () => {
            try {
                const requests = await api.getMyJoinRequests();
                for (const r of requests) {
                    if (cancelled || r.status !== 'declined') continue;
                    toast(`The owner of "${r.groupName}" didn't approve your request to join.`, { duration: 6000 });
                    await api.dismissJoinRequest(r.id);
                }
            } catch (error) {
                console.warn('Could not check join requests', error);
            }
        })();
        return () => { cancelled = true; };
    }, [person?.id, isSyncing]);

    // Listen for group member additions to refresh data
    useEffect(() => {
        const handleGroupMemberAdded = async (event: CustomEvent) => {
            const { groupId } = event.detail;

            try {
                const updatedPeople = await api.getPeople(currentUserId);
                qc.setQueryData(qk.people(currentUserId), updatedPeople);

                const updatedGroups = await api.getGroups(currentUserId);
                qc.setQueryData(qk.groups(currentUserId), updatedGroups);
            } catch (error) {
                console.error('❌ Failed to refresh data after member addition:', error);
            }
        };

        window.addEventListener('groupMemberAdded', handleGroupMemberAdded as EventListener);

        return () => {
            window.removeEventListener('groupMemberAdded', handleGroupMemberAdded as EventListener);
        };
    }, [currentUserId, qc]);

    // Groups realtime handled via useRealtimeGroupsBridge in Query layer
    // Realtime for transactions/payment sources/people/group members handled by bridges

    const handleSelectGroup = (groupId: string) => {
        setSelectedGroupId(groupId);
    };

    const handleGoHome = () => {
        setSelectedGroupId(null);
    };

    const handleAddTransactionClick = () => {
        setEditingTransaction(null);
        setDuplicateFrom(null);
        setIsTransactionModalOpen(true);
    };

    const handleEditTransactionClick = (transaction: Transaction) => {
        setEditingTransaction(transaction);
        if (transaction.type === 'settlement') {
            setIsSettleUpOpen(true);
        } else {
            setIsTransactionModalOpen(true);
        }
    };

    const requestDeleteTransaction = (id: string) => {
        const tx = transactions.find(t => t.id === id) || null;
        setPendingDeleteTransaction(tx);
    };

    const handleConfirmDeleteTransaction = async () => {
        if (!pendingDeleteTransaction) return;
        setIsDeletingTransaction(true);
        try {
            await withSyncTimeout(api.deleteTransaction(pendingDeleteTransaction.id));
            qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => prev.filter(t => t.id !== pendingDeleteTransaction.id));
            setPendingDeleteTransaction(null);
            haptics.medium();
            toast.success('Expense deleted');
        } catch (error) {
            if (isQueuedNetworkError(error)) {
                enqueueWrite({ kind: 'delete', transactionId: pendingDeleteTransaction.id });
                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => overlayPendingTransactions(prev));
                toast.success(offlineSavedMessage());
                setPendingDeleteTransaction(null);
                return;
            }
            console.error('Failed to delete transaction', error);
            Sentry.captureException(error);
            toast.error(error instanceof Error ? error.message : 'Could not delete expense. Try again.');
        } finally {
            setIsDeletingTransaction(false);
        }
    };

    const handleSaveTransaction = async (
        transactionData: Omit<Transaction, 'id' | 'groupId'>,
        clientTransactionId?: string,
        repeat?: RecurringFrequency,
    ) => {
        if (!selectedGroupId && !editingTransaction) return;
        try {
            if (editingTransaction) {
                const updatedTransaction = await withSyncTimeout(api.updateTransaction(editingTransaction.id, {
                    ...transactionData,
                    updatedAt: editingTransaction.updatedAt,
                }));
                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => prev.map(t => t.id === editingTransaction.id ? updatedTransaction : t));
            } else if (selectedGroupId) {
                const created = await withSyncTimeout(api.addTransaction(selectedGroupId, transactionData, clientTransactionId));
                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) =>
                    prev.some(t => t.id === created.id) ? prev : [created, ...prev]
                );
                if (repeat) {
                    try {
                        await api.startRecurringExpense(created.id, repeat);
                        toast.success(`Saved. It will be added again ${frequencyPhrase(repeat)}.`);
                    } catch (repeatError) {
                        console.error('Failed to set expense to repeat', repeatError);
                        toast.error('Saved the expense, but could not set it to repeat.');
                    }
                    void qc.invalidateQueries({ queryKey: qk.transactions(currentUserId) });
                    void qc.invalidateQueries({ queryKey: qk.recurringExpenses(selectedGroupId) });
                }
            }
            haptics.success();
            if (!repeat || editingTransaction) {
                toast.success(editingTransaction ? 'Expense updated' : `Added “${transactionData.description}”`);
            }
            setIsTransactionModalOpen(false);
            setEditingTransaction(null);
            setDuplicateFrom(null);
        } catch (error) {
            if (isQueuedNetworkError(error)) {
                if (editingTransaction) {
                    enqueueWrite({
                        kind: 'update',
                        transactionId: editingTransaction.id,
                        patch: { ...transactionData, updatedAt: editingTransaction.updatedAt },
                    });
                } else if (selectedGroupId && clientTransactionId) {
                    enqueueWrite({
                        kind: 'add',
                        groupId: selectedGroupId,
                        transactionId: clientTransactionId,
                        transaction: transactionData,
                    });
                } else {
                    toast.error('Could not save expense. Try again.');
                    return;
                }
                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => overlayPendingTransactions(prev));
                toast.success(offlineSavedMessage());
                if (repeat && !editingTransaction) {
                    toast.error('Repeat needs a connection, so this one was saved without it.');
                }
                setIsTransactionModalOpen(false);
                setEditingTransaction(null);
                return;
            }
            console.error('Failed to save transaction', error);
            Sentry.captureException(error);
            haptics.error();
            toast.error(error instanceof Error ? error.message : 'Could not save expense. Try again.');
        }
    };

    const handleAddGroupClick = () => {
        setEditingGroup(null);
        setIsGroupModalOpen(true);
    };

    const handleEditGroupClick = () => {
        const selectedGroup = groups.find(g => g.id === selectedGroupId);
        if (selectedGroup) {
            setEditingGroup(selectedGroup);
            setIsGroupModalOpen(true);
        }
    };

    const executeGroupSave = async (groupData: Omit<Group, 'id'>) => {
        if (!editingGroup) return;
        try {
            await api.updateGroup(editingGroup.id, groupData, editingGroup.members);

            // If cute icons was just turned ON, apply emojis to all existing transactions
            const wasEnabled = editingGroup.enableCuteIcons ?? true;
            const nowEnabled = groupData.enableCuteIcons ?? true;
            if (nowEnabled && !wasEnabled) {
                try {
                    await api.batchApplyEmojisToGroupTransactions(editingGroup.id);
                } catch (err) {
                    console.warn('Failed to batch apply emojis to existing transactions:', err);
                }
            }

            await qc.invalidateQueries({ queryKey: qk.groups(currentUserId) });
            setIsGroupModalOpen(false);
            setEditingGroup(null);
        } catch (error) {
            console.error('Failed to save group', error);
            toast.error('Failed to save group updates.');
        }
    };

    const handleSaveGroup = async (groupData: Omit<Group, 'id'>, pendingInvites: { name: string; email: string; personId?: string }[] = []) => {
        try {
            // Validate currentUserId before proceeding
            if (!currentUserId || currentUserId.trim() === '') {
                toast.error('User not properly loaded. Please refresh the page and try again.');
                return;
            }

            if (editingGroup) {
                await executeGroupSave(groupData);
            } else {
                if (!currentUserId) {
                    toast.error('User data not loaded properly. Please refresh the page and try again.');
                    return;
                }

                const newGroup = await api.addGroup(groupData, currentUserId);
                for (const invite of pendingInvites) {
                    try {
                        if (invite.personId) {
                            // Skip a name that was taken off the member list before saving.
                            if (!groupData.members.includes(invite.personId)) continue;
                            await api.emailNameLink(newGroup.id, currentUserId, invite.personId, invite.email);
                            toast.success(`We emailed ${invite.name} a link to join.`);
                            continue;
                        }
                        await api.inviteClaimedMember(newGroup.id, currentUserId, invite.email);
                        toast.success(`${invite.name} must accept the email invite before joining.`);
                    } catch (inviteError) {
                        toast.error(inviteError instanceof Error ? inviteError.message : `Could not invite ${invite.name}.`);
                    }
                }

                qc.setQueryData<Group[]>(qk.groups(currentUserId), (prev = []) => {
                    if (prev.some(g => g.id === newGroup.id)) return prev;
                    return [...prev, newGroup];
                });

                // Close modal first
                setIsGroupModalOpen(false);
                setEditingGroup(null);

                // Wait for next tick to ensure cache update is processed, then select group
                // This ensures React Query has updated the groups array before we try to find it
                await new Promise(resolve => setTimeout(resolve, 0));

                // Verify group exists in cache before selecting
                const cachedGroups = qc.getQueryData<Group[]>(qk.groups(currentUserId)) || [];
                const groupExists = cachedGroups.some(g => g.id === newGroup.id);

                if (groupExists) {
                    setSelectedGroupId(newGroup.id);
                } else {
                    // Fallback: invalidate and refetch, then select
                    await qc.invalidateQueries({ queryKey: qk.groups(currentUserId) });
                    await qc.refetchQueries({ queryKey: qk.groups(currentUserId) });
                    setSelectedGroupId(newGroup.id);
                }
            }
        } catch (error) {
            console.error("Failed to save group", error);
            toast.error(`Error saving group: ${error?.message || error}`);
            // Don't close the modal if there's an error
            return;
        }
    };

    // Add Action Modal handlers
    const handleAddActionClick = () => {
        setIsAddActionModalOpen(true);
    };

    const handleSelectGroupForExpense = (groupId: string) => {
        setSelectedGroupId(groupId);
        setEditingTransaction(null);
        setIsTransactionModalOpen(true);
    };

    const handleCreateGroupFromAddAction = () => {
        setEditingGroup(null);
        setIsGroupModalOpen(true);
    };

    const handleSavePaymentSource = async (sourceData: Omit<PaymentSource, 'id'>) => {
        try {
            const created = await api.addPaymentSource(sourceData, person?.id);
            qc.setQueryData<PaymentSource[]>(qk.paymentSources(currentUserId), (prev = []) => [
                created,
                ...prev.filter((source) => source.id !== created.id),
            ]);
            setLastAddedPaymentSourceId(created.id);
            setPaymentSourceDraftType(undefined);
            setIsPaymentSourceModalOpen(false);
        } catch (error) {
            console.error("Failed to save payment source", error);
            Sentry.captureException(error);
            toast.error(error instanceof Error ? error.message : 'Could not save payment source. Try again.');
        }
    };

    const requestDeletePaymentSource = (id: string) => {
        const src = paymentSources.find(p => p.id === id) || null;
        if (src) setPendingDeletePaymentSource(src);
    };

    const handleArchivePaymentSource = async (id: string) => {
        try {
            await api.archivePaymentSource(id);
            qc.setQueryData<PaymentSource[]>(qk.paymentSources(currentUserId), (prev = []) => prev.map(ps => ps.id === id ? { ...ps, isActive: false } : ps));
        } catch (error) {
            console.error('Failed to archive payment source', error);
            Sentry.captureException(error);
            toast.error(error instanceof Error ? error.message : 'Could not archive payment source. Try again.');
        }
    };

    const handleConfirmDeletePaymentSource = async () => {
        if (!pendingDeletePaymentSource) return;
        setIsDeletingPaymentSource(true);
        try {
            // Optional pre-check: ensure no transactions reference it. For now we allow deletion even if referenced.
            await api.deletePaymentSource(pendingDeletePaymentSource.id);
            qc.setQueryData<PaymentSource[]>(qk.paymentSources(currentUserId), (prev = []) => prev.filter(ps => ps.id !== pendingDeletePaymentSource.id));
            // Also clear from any editing transaction state (defensive) in cache
            qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => prev.map(t => t.paymentSourceId === pendingDeletePaymentSource.id ? { ...t, paymentSourceId: undefined } as Transaction : t));
            setPendingDeletePaymentSource(null);
        } catch (error) {
            console.error('Failed to delete payment source', error);
            Sentry.captureException(error);
            toast.error('Failed to delete payment source. It might be referenced by transactions.');
        } finally {
            setIsDeletingPaymentSource(false);
        }
    };

    const handleViewTransactionDetail = (transaction: Transaction) => {
        setSelectedTransactionForDetail(transaction);
        setIsTransactionDetailOpen(true);
    };

    const handleConfirmDeleteGroup = async () => {
        if (!editingGroup) return;
        setIsProcessingGroupAction(true);
        try {
            if (editingGroup.createdBy !== currentUserId) {
                toast.error('Only the group creator can delete this group.');
                return;
            }
            await deleteGroup(editingGroup.id);
            qc.setQueryData<Group[]>(qk.groups(currentUserId), (prev = []) => prev.filter(g => g.id !== editingGroup.id));
            setIsConfirmDeleteModalOpen(false);
            setIsGroupModalOpen(false);
            setSelectedGroupId(null);
        } catch (e) {
            toast.error(e.message || 'Failed to delete group.');
        } finally {
            setIsProcessingGroupAction(false);
        }
    };

    const handleConfirmLeaveGroup = async () => {
        if (!editingGroup) return;
        setIsProcessingGroupAction(true);
        try {
            await api.leaveGroup(editingGroup.id);
            qc.setQueryData<Group[]>(qk.groups(currentUserId), (prev = []) => prev.filter(g => g.id !== editingGroup.id));
            setIsConfirmLeaveModalOpen(false);
            setIsGroupModalOpen(false);
            setSelectedGroupId(null);
        } catch (e) {
            toast.error(e.message || 'Failed to leave group.');
        } finally {
            setIsProcessingGroupAction(false);
        }
    };

    const loading = isLoading || groupsLoading || txLoading;
    if (authQueryError) {
        return (
            <AuthFailureScreen
                retrying={groupsQuery.isFetching || transactionsQuery.isFetching || paymentSourcesQuery.isFetching || peopleQuery.isFetching}
                onRetry={async () => {
                    await Promise.all([
                        groupsQuery.refetch(),
                        transactionsQuery.refetch(),
                        paymentSourcesQuery.refetch(),
                        peopleQuery.refetch(),
                    ]);
                }}
                onSignOut={signOut}
            />
        );
    }
    if (loading) {
        return (
            <div className="h-screen w-screen flex items-center justify-center bg-background text-foreground font-sans">
                <div className="text-center space-y-3">
                    <div className="animate-spin rounded-full h-10 w-10 border-2 border-primary border-t-transparent mx-auto" />
                    <p className="text-xl text-muted-foreground">Loading your expenses...</p>
                </div>
            </div>
        );
    }

    const selectedGroup = groups.find(g => g.id === selectedGroupId);
    const groupTransactions = transactions.filter(t => t.groupId === selectedGroupId);
    const groupMembers = selectedGroup ? people.filter(p => selectedGroup.members.includes(p.id)) : [];

    return (
        <div className="h-screen w-screen bg-background text-foreground flex font-sans">
            {selectedGroup ? (
                <>
                    <GroupList
                        groups={activeGroups}
                        people={people}
                        selectedGroupId={selectedGroupId}
                        onSelectGroup={handleSelectGroup}
                        onGoHome={handleGoHome}
                        onAddGroup={handleCreateGroupFromAddAction}
                    />
                    <GroupView
                        group={selectedGroup}
                        transactions={groupTransactions}
                        people={people}
                        currentUserId={currentUserId}
                        onAddExpense={() => { setEditingTransaction(null); setIsTransactionModalOpen(true); }}
                        onSettleUp={() => {
                            setEditingTransaction(null);
                            setDefaultSettlePayer(undefined);
                            setDefaultSettleReceiver(undefined);
                            setDefaultSettleAmount(undefined);
                            setIsSettleUpOpen(true);
                        }}
                        onSettlePair={(payerId, receiverId, amount) => {
                            setEditingTransaction(null);
                            setDefaultSettlePayer(payerId);
                            setDefaultSettleReceiver(receiverId);
                            setDefaultSettleAmount(amount);
                            setIsSettleUpOpen(true);
                        }}
                        onEditTransaction={handleEditTransactionClick}
                        onDeleteTransaction={requestDeleteTransaction}
                        onEditGroup={handleEditGroupClick}
                        onGoHome={handleGoHome}
                        onViewDetails={handleViewTransactionDetail}
                    />
                </>
            ) : (
                <div className="flex-1 flex flex-col">
                    <header className="relative z-20 flex items-center justify-between px-page py-2 border-b border-border bg-background safe-area-top">
                        <div className="flex items-center gap-2">
                            <h1 className="text-lg font-extrabold text-foreground tracking-tight">SplitFool<span className="text-primary">.</span></h1>
                            {showUpdating && (
                                <output className="text-xs text-muted-foreground animate-pulse">
                                    Updating...
                                </output>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <UserMenu />
                            <button
                                type="button"
                                onClick={() => setIsSettingsModalOpen(true)}
                                onPointerEnter={preloadSettings}
                                className="p-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-full transition-colors"
                                aria-label="Open App Settings"
                            >
                                <SettingsIcon />
                            </button>
                        </div>
                    </header>
                    <div className="flex-1">
                        <HomeScreen
                            groups={activeGroups}
                            transactions={transactions}
                            people={people}
                            currentUserId={currentUserId}
                            onSelectGroup={handleSelectGroup}
                            onAddGroup={handleCreateGroupFromAddAction}
                            onSettleLine={({ groupId, payerId, receiverId, amount }) => {
                                setEditingTransaction(null);
                                setDefaultSettlePayer(payerId);
                                setDefaultSettleReceiver(receiverId);
                                setDefaultSettleAmount(amount);
                                handleSelectGroup(groupId);
                                setIsSettleUpOpen(true);
                            }}
                        />
                    </div>
                </div>
            )}
            {isSettingsModalOpen && (
                <Suspense fallback={<ModalShell />}>
                    <SettingsModal
                        isOpen={isSettingsModalOpen}
                        onClose={() => setIsSettingsModalOpen(false)}
                        onManagePaymentSources={() => setIsPaymentSourceManageOpen(true)}
                        currentUserId={currentUserId}
                        currentUserPerson={person}
                        theme={theme}
                        onThemeChange={setTheme}
                    />
                </Suspense>
            )}

            {isTransactionModalOpen && selectedGroup && (
                <Suspense fallback={<ModalShell />}>
                    <TransactionFormModal
                        isOpen={isTransactionModalOpen}
                        onClose={() => { setIsTransactionModalOpen(false); setEditingTransaction(null); setDuplicateFrom(null); }}
                        onSave={handleSaveTransaction}
                        transaction={editingTransaction}
                        template={duplicateFrom}
                        people={groupMembers}
                        currentUserId={currentUserId}
                        paymentSources={paymentSources}
                        onAddNewPaymentSource={(type) => {
                            setPaymentSourceDraftType(type);
                            setIsPaymentSourceModalOpen(true);
                        }}
                        lastAddedPaymentSourceId={lastAddedPaymentSourceId}
                        enableCuteIcons={selectedGroup.enableCuteIcons ?? true}
                        currency={selectedGroup.currency}
                    />
                </Suspense>
            )}

            {isGroupModalOpen && (
                <Suspense fallback={<ModalShell />}>
                    <GroupFormModal
                        isOpen={isGroupModalOpen}
                        onClose={() => setIsGroupModalOpen(false)}
                        onSave={handleSaveGroup}
                        group={editingGroup}
                        allPeople={people}
                        currentUserId={currentUserId}
                        currentUserName={person?.name || user?.fullName || ''}
                        groupBalances={groupBalances}
                        allSettled={allSettled}
                        userSettled={userSettled}
                        isProcessingGroupAction={isProcessingGroupAction}
                        onDeleteGroup={() => {
                            if (!editingGroup) return;
                            setIsConfirmDeleteModalOpen(true);
                        }}
                        onLeaveGroup={() => {
                            if (!editingGroup) return;
                            setIsConfirmLeaveModalOpen(true);
                        }}
                        onOpenPaymentSources={() => {
                            setIsGroupModalOpen(false);
                            setIsPaymentSourceManageOpen(true);
                        }}
                        hasTransactions={Boolean(editingGroup && transactions.some(t => t.groupId === editingGroup.id))}
                    />
                </Suspense>
            )}

            {isPaymentSourceModalOpen && (
                <Suspense fallback={<ModalShell />}>
                    <PaymentSourceFormModal
                        isOpen={isPaymentSourceModalOpen}
                        onClose={() => { setPaymentSourceDraftType(undefined); setIsPaymentSourceModalOpen(false); }}
                        initialType={paymentSourceDraftType}
                        onSave={handleSavePaymentSource}
                    />
                </Suspense>
            )}

            {/* Confirm Delete Transaction Modal */}
            {pendingDeleteTransaction && (
                <Suspense fallback={<ModalShell />}>
                    <ConfirmDeleteModal
                        open={!!pendingDeleteTransaction}
                        entityType="transaction"
                        entityName={pendingDeleteTransaction.description}
                        impactDescription="Balances will recalculate after deletion. This cannot be undone."
                        onCancel={() => setPendingDeleteTransaction(null)}
                        onConfirm={async () => {
                            await handleConfirmDeleteTransaction();
                        }}
                    />
                </Suspense>
            )}

            {pendingDeletePaymentSource && (
                <Suspense fallback={<ModalShell />}>
                    <ConfirmDeleteModal
                        open={!!pendingDeletePaymentSource}
                        entityType="paymentSource"
                        entityName={pendingDeletePaymentSource.name}
                        impactDescription={`This source is referenced in ${paymentSourceUsageCounts[pendingDeletePaymentSource.id] || 0} transaction(s). ${paymentSourceLastUsed[pendingDeletePaymentSource.id] ? `Last used on ${paymentSourceLastUsed[pendingDeletePaymentSource.id]}. ` : ''}After deletion those transactions will display no payment source. This cannot be undone.`}
                        loading={isDeletingPaymentSource}
                        onCancel={() => setPendingDeletePaymentSource(null)}
                        onConfirm={async () => { await handleConfirmDeletePaymentSource(); }}
                    />
                </Suspense>
            )}


            {isPaymentSourceManageOpen && (
                <Suspense fallback={<ModalShell />}>
                    <PaymentSourceManageModal
                        isOpen={isPaymentSourceManageOpen}
                        onClose={() => setIsPaymentSourceManageOpen(false)}
                        paymentSources={paymentSources}
                        usageCounts={paymentSourceUsageCounts}
                        lastUsedMap={paymentSourceLastUsed}
                        onAddNew={() => {
                            setIsPaymentSourceManageOpen(false);
                            setIsPaymentSourceModalOpen(true);
                        }}
                        onRequestDelete={(id) => requestDeletePaymentSource(id)}
                        onArchive={(id) => handleArchivePaymentSource(id)}
                    />
                </Suspense>
            )}

            {joinPrompt && (
                <JoinGroupModal
                    open
                    groupName={joinPrompt.groupName}
                    ownerName={joinPrompt.ownerName}
                    seats={joinPrompt.seats}
                    seatName={joinPrompt.seatName}
                    approvalRequired={joinPrompt.approvalRequired}
                    onChoose={async (seatId) => {
                        const { token, personId } = joinPrompt;
                        await finishInviteAcceptance(token, personId, seatId);
                        setJoinPrompt(null);
                    }}
                    onCancel={() => {
                        setJoinPrompt(null);
                        window.history.replaceState({}, '', '/');
                        window.dispatchEvent(new Event('kb-invite-cleared'));
                    }}
                />
            )}

            {isSettleUpOpen && selectedGroup && (
                <Suspense fallback={<ModalShell />}>
                <SettleUpModal
                    open={isSettleUpOpen}
                    onClose={() => {
                        setIsSettleUpOpen(false);
                        setEditingTransaction(null);
                    }}
                    groupId={selectedGroup.id}
                    members={groupMembers}
                    paymentSources={paymentSources}
                    transactions={groupTransactions}
                    currency={selectedGroup.currency}
                    defaultPayerId={defaultSettlePayer}
                    defaultReceiverId={defaultSettleReceiver}
                    defaultAmount={defaultSettleAmount}
                    initialTransaction={editingTransaction?.type === 'settlement' ? editingTransaction : undefined}
                    onSubmit={async (tx, context) => {
                        try {
                            if (editingTransaction && editingTransaction.type === 'settlement') {
                                const updated = await withSyncTimeout(api.updateTransaction(editingTransaction.id, {
                                    ...tx,
                                    updatedAt: editingTransaction.updatedAt,
                                }));
                                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => prev.map(t => t.id === editingTransaction.id ? updated : t));
                                return updated;
                            }
                            if (!context) throw new Error('Settlement write context is required.');
                            const created = await withSyncTimeout(api.settleUp(selectedGroup.id, tx, context));
                            qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) =>
                                prev.some(t => t.id === created.id) ? prev : [created, ...prev]
                            );
                            return created;
                        } catch (error) {
                            if (!isQueuedNetworkError(error)) throw error;
                            if (editingTransaction && editingTransaction.type === 'settlement') {
                                enqueueWrite({
                                    kind: 'update',
                                    transactionId: editingTransaction.id,
                                    patch: { ...tx, updatedAt: editingTransaction.updatedAt },
                                });
                                qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => overlayPendingTransactions(prev));
                                return { ...editingTransaction, ...tx, pendingSync: true };
                            }
                            if (!context) throw error;
                            enqueueWrite({
                                kind: 'settle',
                                groupId: selectedGroup.id,
                                transaction: tx,
                                context,
                            });
                            qc.setQueryData<Transaction[]>(qk.transactions(currentUserId), (prev = []) => overlayPendingTransactions(prev));
                            return { ...tx, id: context.transactionId, groupId: selectedGroup.id, pendingSync: true };
                        }
                    }}
                    onCreated={(_tx: Transaction) => {
                        haptics.success();
                        setIsSettleUpOpen(false);
                        setDefaultSettleAmount(undefined);
                        setEditingTransaction(null);
                    }}
                />
                </Suspense>
            )}

            {isTransactionDetailOpen && selectedTransactionForDetail && (
                <Suspense fallback={<ModalShell />}>
                    <TransactionDetailModal
                        transaction={selectedTransactionForDetail}
                        onClose={() => {
                            setIsTransactionDetailOpen(false);
                            setSelectedTransactionForDetail(null);
                        }}
                        groupMembers={groupMembers}
                        paymentSources={paymentSources}
                        currentUserId={currentUserId}
                        groupOwnerId={selectedGroup?.createdBy}
                        onEdit={(transaction) => {
                            setEditingTransaction(transaction);
                            setIsTransactionModalOpen(true);
                            setIsTransactionDetailOpen(false);
                            setSelectedTransactionForDetail(null);
                        }}
                        onDuplicate={(transaction) => {
                            setEditingTransaction(null);
                            setDuplicateFrom(transaction);
                            setIsTransactionModalOpen(true);
                            setIsTransactionDetailOpen(false);
                            setSelectedTransactionForDetail(null);
                        }}
                        onDelete={(transaction) => {
                            setPendingDeleteTransaction(transaction);
                            setIsTransactionDetailOpen(false);
                            setSelectedTransactionForDetail(null);
                        }}
                    />
                </Suspense>
            )}

            <Suspense fallback={null}>
                <AddActionModal
                    open={isAddActionModalOpen}
                    onClose={() => setIsAddActionModalOpen(false)}
                    groups={activeGroups}
                    onCreateGroup={handleCreateGroupFromAddAction}
                    onSelectGroupForExpense={handleSelectGroupForExpense}
                    currentGroupId={selectedGroupId}
                />
            </Suspense>

            <RealtimeStatus />


            {/* Global destructive action confirmations */}
            {isConfirmDeleteModalOpen && editingGroup && (
                <Suspense fallback={<ModalShell />}>
                    <ConfirmDeleteModal
                        open={isConfirmDeleteModalOpen}
                        entityType="group"
                        entityName={editingGroup.name}
                        loading={isProcessingGroupAction}
                        onConfirm={handleConfirmDeleteGroup}
                        onCancel={() => setIsConfirmDeleteModalOpen(false)}
                    />
                </Suspense>
            )}

            {isConfirmLeaveModalOpen && editingGroup && (
                <Suspense fallback={<ModalShell />}>
                    <LeaveGroupModal
                        isOpen={isConfirmLeaveModalOpen}
                        loading={isProcessingGroupAction}
                        onClose={() => setIsConfirmLeaveModalOpen(false)}
                        onLeave={handleConfirmLeaveGroup}
                    />
                </Suspense>
            )}

        </div>
    );
}

// Show sign-in screen when not authenticated
import { App as CapacitorApp } from '@capacitor/app';
import AuthScreen from './components/auth/AuthScreen';
import AgeGate from './components/auth/AgeGate';
import { readAgeCheck } from './utils/ageCheck';
import WelcomeScreen from './components/auth/WelcomeScreen';
import SsoFinish from './components/auth/SsoFinish';
import { useNativeOAuth } from './hooks/useNativeOAuth';
import { isSsoFlowPending } from './utils/nativeDeepLinks';
import { hideSplashOnce } from './lib/splash';

/** True while the URL is part of a Clerk sign-in round trip. */
const isSsoCallbackLocation = (): boolean => {
    if (typeof window === 'undefined') return false;
    const { pathname, search, hash } = window.location;
    return (
        pathname.startsWith('/sso-callback') ||
        pathname.includes('native-sso') ||
        search.includes('__clerk_status') ||
        hash.includes('__clerk_status') ||
        search.includes('__clerk_created_session') ||
        isSsoFlowPending()
    );
};

/** Spinner while Clerk loads or the profile syncs. */
const ConnectingScreen: React.FC<{ isSyncing: boolean; takingLong: boolean }> = ({ isSyncing, takingLong }) => (
    <div className="h-screen w-screen flex items-center justify-center bg-background text-foreground font-sans p-6">
        <div className="text-center max-w-sm">
            <div className="animate-spin rounded-full h-12 w-12 border-2 border-primary border-t-transparent mx-auto mb-4" />
            <p className="text-foreground font-medium mb-1">
                {isSyncing ? "Syncing profile..." : "Connecting to authentication..."}
            </p>
            <p className="text-xs text-muted-foreground">Please wait a moment</p>
            {takingLong && (
                <div className="mt-6 p-4 bg-card border border-border rounded-xl text-xs space-y-3">
                    <p className="text-muted-foreground">Taking longer than usual to connect. Please check your internet connection.</p>
                    <button
                        onClick={() => window.location.reload()}
                        className="w-full py-2 px-4 bg-primary text-primary-foreground rounded-lg font-medium hover:bg-primary/90 transition-colors"
                    >
                        Retry / Reload
                    </button>
                </div>
            )}
        </div>
    </div>
);

/** Sign-in entry: welcome screen then email form on the phone app, form on the web. */
const SignedOutScreen: React.FC<{
    isNative: boolean;
    showEmailAuth: boolean;
    setShowEmailAuth: (show: boolean) => void;
}> = ({ isNative, showEmailAuth, setShowEmailAuth }) => {
    if (!isNative) return <AuthScreen />;
    if (showEmailAuth) return <AuthScreen onBack={() => setShowEmailAuth(false)} />;
    return <WelcomeScreen onContinue={() => setShowEmailAuth(true)} />;
};

const AppWithAuth: React.FC = () => {
    const { user, person, loading, isSyncing, authError, retryAuth, signOut, isPreview } = useAuth();
    const { isNative } = useNativeOAuth();
    const [showEmailAuth, setShowEmailAuth] = useState(false);
    const [takingLong, setTakingLong] = useState(false);
    const [isSsoCallback, setIsSsoCallback] = useState(isSsoCallbackLocation);

    // With saved groups on this device, show them instead of waiting for Clerk.
    const waitingForAuth = (loading && !isPreview) || Boolean(user && isSyncing && !person);
    useEffect(() => {
        if (!waitingForAuth) hideSplashOnce();
    }, [waitingForAuth]);

    useEffect(() => {
        if (!loading) {
            setTakingLong(false);
            return;
        }
        const timer = setTimeout(() => {
            setTakingLong(true);
        }, 6000);
        return () => clearTimeout(timer);
    }, [loading]);

    // Check if there's an invite token in the URL or SSO callback
    const [inviteInfo, setInviteInfo] = useState<{ token: string; groupName?: string } | null>(null);
    const hadSignedInUser = useRef(false);

    useEffect(() => {
        const clearInvite = () => setInviteInfo(null);
        window.addEventListener('kb-invite-cleared', clearInvite);
        return () => window.removeEventListener('kb-invite-cleared', clearInvite);
    }, []);

    useEffect(() => {
        if (user) {
            hadSignedInUser.current = true;
            return;
        }
        if (!hadSignedInUser.current) return;
        hadSignedInUser.current = false;
        setInviteInfo(null);
        if (window.location.pathname.startsWith('/invite/')) {
            window.history.replaceState({}, '', '/');
        }
    }, [user]);

    useEffect(() => {
        if (!isNative) return;
        let handle: { remove: () => Promise<void> } | undefined;
        const sub = CapacitorApp.addListener('backButton', () => {
            if (user) return;
            if (isSsoCallback || inviteInfo?.token) return;
            if (showEmailAuth) {
                setShowEmailAuth(false);
                return;
            }
            CapacitorApp.exitApp();
        });
        sub.then((l) => { handle = l; }).catch(() => {});
        return () => { handle?.remove(); };
    }, [user, isNative, isSsoCallback, inviteInfo, showEmailAuth]);

    useEffect(() => {
        const syncFromLocation = () => {
            const urlPath = window.location.pathname;
            const inviteMatch = urlPath.match(/^\/invite\/(.+)$/);
            if (inviteMatch) {
                const token = inviteMatch[1];
                localStorage.setItem('pendingInviteToken', token);
                setInviteInfo({ token });
            }
            setIsSsoCallback(isSsoCallbackLocation());
        };
        syncFromLocation();
        window.addEventListener('popstate', syncFromLocation);
        return () => window.removeEventListener('popstate', syncFromLocation);
    }, []);

    useEffect(() => {
        if (user && isSsoCallback) {
            window.history.replaceState({}, '', '/');
            setIsSsoCallback(false);
        }
    }, [user, isSsoCallback]);

    if (isSsoCallback) {
        return <SsoFinish />;
    }

    if (user && authError) {
        return (
            <AuthFailureScreen
                retrying={isSyncing}
                onRetry={retryAuth}
                onSignOut={signOut}
            />
        );
    }

    if (waitingForAuth) {
        return <ConnectingScreen isSyncing={isSyncing} takingLong={takingLong} />;
    }

    // Every account answers the age question once before using the app.
    if (user && readAgeCheck(user.unsafeMetadata) !== 'passed') {
        return <AgeGate onSignOut={signOut} />;
    }

    // Saved groups first: sign-in is still finishing in the background.
    if (isPreview && !inviteInfo?.token) {
        return <App />;
    }

    // Dedicated Invite Acceptance Page (works pre/post auth)
    if (!user && inviteInfo?.token) {
        return <InvitePage />;
    }

    if (!user) {
        return (
            <SignedOutScreen
                isNative={isNative}
                showEmailAuth={showEmailAuth}
                setShowEmailAuth={setShowEmailAuth}
            />
        );
    }

    return <App />;
};


export default AppWithAuth;
