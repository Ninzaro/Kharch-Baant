import React, { useState, useEffect } from 'react';
import { Group, Person, Currency, CURRENCIES, GroupType, GROUP_TYPES } from '../types';
import Avatar from './Avatar';
import { CloseIcon, PlusIcon, ShareIcon, CalendarIcon } from './icons/Icons';
import MemberInviteModal from './MemberInviteModal';
import BaseModal from './BaseModal';
import { createGroupInvite, resetGroupLinks, setGroupJoinApproval } from '../services/supabaseApiService';
import toast from 'react-hot-toast';

interface GroupFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (group: Omit<Group, 'id'>, pendingInvites?: { name: string; email: string; personId?: string }[]) => void;
    group: Group | null;
    allPeople: Person[];
    currentUserId: string;
    currentUserName?: string;
    groupBalances?: Record<string, number>;
    allSettled?: boolean;
    userSettled?: boolean;
    isProcessingGroupAction?: boolean;
    onDeleteGroup?: () => void;
    onLeaveGroup?: () => void;
    onOpenPaymentSources?: () => void;
    hasTransactions?: boolean;
}

const GroupFormModal: React.FC<GroupFormModalProps> = ({
    isOpen,
    onClose,
    onSave,
    group,
    allPeople,
    currentUserId,
    currentUserName,
    groupBalances,
    allSettled,
    userSettled,
    isProcessingGroupAction,
    onDeleteGroup,
    onLeaveGroup,
    onOpenPaymentSources,
    hasTransactions = false,
}) => {
    const [name, setName] = useState('');
    const [members, setMembers] = useState<string[]>([currentUserId]);
    const [currency, setCurrency] = useState<Currency>('INR');
    const [groupType, setGroupType] = useState<GroupType>('other');
    const [tripStartDate, setTripStartDate] = useState('');
    const [tripEndDate, setTripEndDate] = useState('');
    const [enableCuteIcons, setEnableCuteIcons] = useState(true);
    const [pendingInvites, setPendingInvites] = useState<{ name: string; email: string; personId?: string }[]>([]);
    const [connectSeat, setConnectSeat] = useState<Person | null>(null);
    const [connectEmail, setConnectEmail] = useState('');
    const [connectUrl, setConnectUrl] = useState<string | null>(null);
    const [connectBusy, setConnectBusy] = useState(false);
    const [showAddMemberModal, setShowAddMemberModal] = useState(false);
    // Local copy of people so we can optimistically add newly created person without parent refresh
    const [localPeople, setLocalPeople] = useState<Person[]>(allPeople);

    // Share modal state
    const [isShareModalOpen, setIsShareModalOpen] = useState(false);
    const [shareData, setShareData] = useState<{ url: string; message: string; groupName: string } | null>(null);

    const requiresTripDates = (type: GroupType) => type === 'trip' || type === 'family_trip';

    useEffect(() => {
        if (group) {
            setName(group.name);
            setMembers(group.members);
            setCurrency(group.currency);
            setGroupType(group.groupType);
            setTripStartDate(group.tripStartDate || '');
            setTripEndDate(group.tripEndDate || '');
            setEnableCuteIcons(group.enableCuteIcons !== false); // Default to true if undefined
        } else {
            setName('');
            setMembers([currentUserId]);
            setCurrency('INR');
            setGroupType('other');
            setTripStartDate('');
            setTripEndDate('');
            setEnableCuteIcons(true);
            setPendingInvites([]);
        }
    }, [group, currentUserId, isOpen]);

    // Keep local people in sync when upstream changes (except when we already added new ones locally)
    useEffect(() => {
        // naive merge by id to preserve any locally added entries
        setLocalPeople(prev => {
            const map = new Map(prev.map(p => [p.id, p]));
            for (const p of allPeople) map.set(p.id, p);

            // CRITICAL FIX: Ensure current user is always in localPeople
            // This fixes the issue where creator doesn't appear in members list
            const currentUserInMap = map.has(currentUserId);
            if (!currentUserInMap && currentUserId) {
                const currentUserFromAllPeople = allPeople.find(p => p.id === currentUserId);
                if (currentUserFromAllPeople) {
                    map.set(currentUserId, currentUserFromAllPeople);
                }
            }

            return Array.from(map.values());
        });
    }, [allPeople, currentUserId]);

    const handleGroupTypeChange = (value: GroupType) => {
        setGroupType(value);
        if (!requiresTripDates(value)) {
            setTripStartDate('');
            setTripEndDate('');
        }
    };

    const addMember = (personId: string) => {
        if (!members.includes(personId)) {
            setMembers(prev => [...prev, personId]);
        }
    };

    const removeMember = (personId: string) => {
        if (personId === currentUserId) return;
        const bal = groupBalances?.[personId] ?? 0;
        if (Math.abs(bal) >= 0.01) {
            toast.error("Settle this member's balance before removing them.");
            return;
        }
        setMembers(prev => prev.filter(id => id !== personId));
    };

    const handleSubmit = (e?: React.FormEvent | React.MouseEvent) => {
        e?.preventDefault();
        if (!name || members.length === 0) {
            return;
        }

        if (requiresTripDates(groupType)) {
            if (!tripStartDate || !tripEndDate) {
                const today = new Date().toISOString().split('T')[0];
                setTripStartDate(today);
                setTripEndDate(today);
                toast.success('Trip dates were auto-set to today. Please adjust them as needed and save again.');
                return;
            }

            if (new Date(tripStartDate) > new Date(tripEndDate)) {
                toast.error('Trip start date cannot be after the end date.');
                return;
            }
        }

        const payload: Omit<Group, 'id'> = {
            name,
            members,
            currency,
            groupType,
            tripStartDate: requiresTripDates(groupType) ? tripStartDate : undefined,
            tripEndDate: requiresTripDates(groupType) ? tripEndDate : undefined,
            enableCuteIcons,
        };

        onSave(payload, pendingInvites);
        // Don't call onClose() here - let the parent handle it after API success
    };

    const handleInvite = async () => {
        if (!group?.id) {
            toast.error('Please save the group first before creating an invite link.');
            return;
        }

        try {
            // Create a real invite link using the invite system
            const inviteResponse = await createGroupInvite({
                groupId: group.id,
                invitedBy: currentUserId,
                maxUses: null, // Unlimited uses
                expiresInDays: 7
            });

            const inviteUrl = inviteResponse.inviteUrl;
            const message = `🎉 You're invited to join "${group.name}" on SplitFool!\n\nTrack and split expenses together easily. Click the link below to join:\n\n${inviteUrl}\n\n✨ New users can sign up instantly!\n⏰ Link expires in 7 days`;

            // Show share options modal
            setShareData({ url: inviteUrl, message, groupName: group.name });
            setIsShareModalOpen(true);
        } catch (error) {
            console.error('Failed to create invite link:', error);
            toast.error('Failed to create invite link. Please try again.');
        }
    };

    const [approveNewMembers, setApproveNewMembers] = useState<boolean>(Boolean(group?.approveNewMembers));
    const [linkBusy, setLinkBusy] = useState(false);
    useEffect(() => {
        setApproveNewMembers(Boolean(group?.approveNewMembers));
    }, [group?.id, group?.approveNewMembers]);

    const toggleApproval = async () => {
        if (!group?.id || linkBusy) return;
        const next = !approveNewMembers;
        setLinkBusy(true);
        try {
            const res = await setGroupJoinApproval(group.id, next);
            if (!res.success) {
                toast.error(res.error || 'Could not change this setting.');
                return;
            }
            setApproveNewMembers(next);
            toast.success(next ? 'New members now wait for your approval.' : 'New members join straight away.');
        } finally {
            setLinkBusy(false);
        }
    };

    const handleResetLinks = async () => {
        if (!group?.id || linkBusy) return;
        if (!window.confirm('Switch off every invite link for this group? People who already joined stay in.')) return;
        setLinkBusy(true);
        try {
            const res = await resetGroupLinks(group.id);
            if (!res.success) {
                toast.error(res.error || 'Could not reset the links.');
                return;
            }
            toast.success('Old links no longer work. Share a new one when you need it.');
        } finally {
            setLinkBusy(false);
        }
    };

    const openConnect = (person: Person) => {
        setConnectSeat(person);
        setConnectEmail('');
        setConnectUrl(null);
    };

    const ensureSeatInvite = async (email?: string) => {
        if (!group?.id || !connectSeat) {
            toast.error('Save the group first, then connect this member.');
            return null;
        }
        if (!email && connectUrl) return connectUrl;
        const inviteResponse = await createGroupInvite({
            groupId: group.id,
            invitedBy: currentUserId,
            forPersonId: connectSeat.id,
            maxUses: 1,
            expiresInDays: 7,
            emails: email ? [email] : undefined,
        });
        setConnectUrl(inviteResponse.inviteUrl);
        return inviteResponse.inviteUrl;
    };

    const seatMessage = (url: string) => (
        `You're invited to take ${connectSeat?.name ?? 'a member'}'s place in "${group?.name ?? 'a group'}" on SplitFool. Their existing expenses stay with you:\n\n${url}`
    );

    const handleConnectEmail = async () => {
        const email = connectEmail.trim().toLowerCase();
        if (!email.includes('@')) {
            toast.error('Enter their email address.');
            return;
        }
        setConnectBusy(true);
        try {
            const url = await ensureSeatInvite(email);
            if (!url) return;
            toast.success(`Invite sent. ${connectSeat?.name} keeps their expenses when they accept.`);
            setConnectSeat(null);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not send the invite.');
        } finally {
            setConnectBusy(false);
        }
    };

    const handleConnectLink = async (channel: 'whatsapp' | 'sms' | 'copy') => {
        setConnectBusy(true);
        try {
            const url = await ensureSeatInvite();
            if (!url || !connectSeat) return;
            const message = seatMessage(url);
            if (channel === 'whatsapp') {
                window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
            } else if (channel === 'sms') {
                window.location.href = `sms:?body=${encodeURIComponent(message)}`;
            } else {
                await navigator.clipboard.writeText(message);
                toast.success('Invite message copied.');
            }
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not create the invite link.');
        } finally {
            setConnectBusy(false);
        }
    };

    const handleWhatsAppShare = () => {
        if (!shareData) return;
        const encodedMessage = encodeURIComponent(shareData.message);
        window.open(`https://wa.me/?text=${encodedMessage}`, '_blank');
    };

    const handleSMSShare = () => {
        if (!shareData) return;
        const encodedMessage = encodeURIComponent(shareData.message);
        // For mobile devices, use sms: protocol
        window.location.href = `sms:?body=${encodedMessage}`;
    };

    const handleCopyLink = () => {
        if (!shareData) return;
        navigator.clipboard.writeText(shareData.message);
        toast.success('Invite message copied to clipboard!');
    };

    const handleNativeShare = async () => {
        if (!shareData) return;

        try {
            await navigator.share({
                title: 'Join my group on SplitFool!',
                text: `Join "${shareData.groupName}" on SplitFool to split expenses together.`,
                url: shareData.url
            });
        } catch (error) {
            // User cancelled or share not supported
            console.log('Share cancelled or not supported');
        }
    };

    if (!isOpen) return null;

    const peopleMap = new Map(localPeople.map(p => [p.id, p]));
    const canManageMembers = !group || group.createdBy === currentUserId;

    // CRITICAL FIX: Handle missing current user with fallback
    const currentMembers = members.map(id => {
        const person = peopleMap.get(id);
        if (!person && id === currentUserId) {
            const fallbackName = currentUserName || 'Me';
            return {
                id: currentUserId,
                name: fallbackName,
                avatarUrl: ''
            };
        }
        return person;
    }).filter(Boolean);

    const availableContacts = localPeople.filter(p => !members.includes(p.id));

    return (
        <>
            <BaseModal
                open={isOpen}
                onClose={onClose}
                title={group ? 'Group Settings' : 'Create Group'}
                size="md"
                description={<span className="text-muted-foreground text-sm">Configure group details and manage members.</span>}
                footer={
                    <>
                        {/* Delete (creator) / Leave (member): only when editing an existing group */}
                        {group && (
                            <div className="flex flex-col gap-2 mb-2">
                                {group.createdBy === currentUserId ? (
                                    <button
                                        type="button"
                                        className="px-3 py-2 bg-destructive/90 hover:bg-destructive text-destructive-foreground text-sm rounded-md disabled:opacity-50"
                                        disabled={!allSettled || isProcessingGroupAction}
                                        title={!allSettled ? 'All balances must be settled to delete the group.' : ''}
                                        onClick={onDeleteGroup}
                                    >
                                        {isProcessingGroupAction ? 'Deleting...' : 'Delete Group'}
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        className="px-3 py-2 bg-destructive/90 hover:bg-destructive text-destructive-foreground text-sm rounded-md disabled:opacity-50"
                                        disabled={!userSettled || isProcessingGroupAction}
                                        title={!userSettled ? 'You must settle your balance before leaving.' : ''}
                                        onClick={onLeaveGroup}
                                    >
                                        {isProcessingGroupAction ? 'Leaving...' : 'Leave Group'}
                                    </button>
                                )}
                            </div>
                        )}
                        <button type="button" onClick={onClose} className="px-4 py-2 bg-secondary text-secondary-foreground rounded-md hover:bg-secondary/80">Cancel</button>
                        {canManageMembers && (
                            <button
                                type="submit"
                                form="group-form"
                                className="px-4 py-2 bg-gradient-to-br from-primary to-accent text-foreground rounded-md hover:from-primary/90 hover:to-accent/90"
                            >
                                Save Group
                            </button>
                        )}
                    </>
                }
            >
                <form id="group-form" onSubmit={handleSubmit} className="flex-grow overflow-y-auto space-y-4 pr-2">
                    <div>
                        <label htmlFor="group-name" className="block text-sm font-medium text-muted-foreground mb-1">Group Name</label>
                        <input
                            type="text"
                            id="group-name"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            className="w-full bg-card border border-border text-foreground rounded-md p-2 focus:ring-ring focus:border-ring"
                            required
                        />
                    </div>
                    <div>
                        <label htmlFor="currency" className="block text-sm font-medium text-muted-foreground mb-1">Currency</label>
                        <select
                            id="currency"
                            value={currency}
                            onChange={e => setCurrency(e.target.value as Currency)}
                            disabled={Boolean(group && hasTransactions)}
                            title={group && hasTransactions ? 'Currency is locked after the first expense' : undefined}
                            className="w-full bg-card border border-border text-foreground rounded-md p-2 focus:ring-ring focus:border-ring disabled:opacity-60"
                        >
                            {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.name} ({c.symbol})</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="group-type" className="block text-sm font-medium text-muted-foreground mb-1">Group Type</label>
                        <select
                            id="group-type"
                            value={groupType}
                            onChange={e => handleGroupTypeChange(e.target.value as GroupType)}
                            className="w-full bg-card border border-border text-foreground rounded-md p-2 focus:ring-ring focus:border-ring"
                        >
                            {GROUP_TYPES.map(option => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                        </select>
                    </div>

                    {requiresTripDates(groupType) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label htmlFor="trip-start" className="block text-sm font-medium text-muted-foreground mb-1">Trip Start Date</label>
                                <div className="relative">
                                    <input
                                        id="trip-start"
                                        type="date"
                                        value={tripStartDate}
                                        onChange={e => setTripStartDate(e.target.value)}
                                        className="w-full bg-card border border-border text-foreground rounded-md p-2 pr-10 focus:ring-ring focus:border-ring [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute"
                                    />
                                    <button type="button" className="absolute inset-y-0 right-0 flex items-center pr-3" onClick={() => (document.getElementById('trip-start') as HTMLInputElement)?.showPicker?.()}>
                                        <CalendarIcon className="h-5 w-5 text-muted-foreground" />
                                    </button>
                                </div>
                            </div>
                            <div>
                                <label htmlFor="trip-end" className="block text-sm font-medium text-muted-foreground mb-1">Trip End Date</label>
                                <div className="relative">
                                    <input
                                        id="trip-end"
                                        type="date"
                                        value={tripEndDate}
                                        onChange={e => setTripEndDate(e.target.value)}
                                        className="w-full bg-card border border-border text-foreground rounded-md p-2 pr-10 focus:ring-ring focus:border-ring [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute"
                                        min={tripStartDate || undefined}
                                    />
                                    <button type="button" className="absolute inset-y-0 right-0 flex items-center pr-3" onClick={() => (document.getElementById('trip-end') as HTMLInputElement)?.showPicker?.()}>
                                        <CalendarIcon className="h-5 w-5 text-muted-foreground" />
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex items-center justify-between bg-overlay/20 p-3 rounded-md">
                        <div>
                            <label htmlFor="cute-icons-toggle" className="block text-sm font-medium text-muted-foreground">Cute Icons</label>
                            <p className="text-xs text-muted-foreground">Auto-add emojis to expenses (e.g., ✈️ for Travel)</p>
                        </div>
                        <button
                            type="button"
                            id="cute-icons-toggle"
                            onClick={() => setEnableCuteIcons(!enableCuteIcons)}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background ${enableCuteIcons ? 'bg-primary' : 'bg-muted'}`}
                        >
                            <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-primary-foreground transition-transform ${enableCuteIcons ? 'translate-x-6' : 'translate-x-1'}`}
                            />
                        </button>
                    </div>

                    {/* Members Management */}
                    <div className="space-y-4">
                        <label className="block text-sm font-medium text-muted-foreground">Members</label>

                        {/* Current Members List */}
                        <div className="space-y-2">
                            {pendingInvites.filter(invite => !invite.personId).map(invite => (
                                <div key={invite.email} className="flex items-center justify-between bg-muted p-2 rounded-md">
                                    <div className="min-w-0">
                                        <span className="font-medium">{invite.name}</span>
                                        <p className="text-xs text-muted-foreground truncate">Invite sends when you save</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setPendingInvites(prev => prev.filter(item => item.email !== invite.email))}
                                        className="p-1 text-muted-foreground hover:text-foreground rounded-full"
                                        aria-label={`Remove invite for ${invite.name}`}
                                    >
                                        <CloseIcon />
                                    </button>
                                </div>
                            ))}
                            {currentMembers.map(p => (
                                <div key={p.id} className="flex items-center justify-between bg-foreground/5 p-2 rounded-md">
                                    <div className="flex items-center gap-3">
                                        <Avatar id={p.id} name={p.name} avatarUrl={p.avatarUrl} size="md" />
                                        <span className="font-medium">{p.name}</span>
                                    </div>
                                    {canManageMembers && p.id !== currentUserId && (
                                        <div className="flex items-center gap-1">
                                            {group && p.isClaimed === false && (
                                                <button
                                                    type="button"
                                                    onClick={() => openConnect(p)}
                                                    className="px-2 py-1 text-xs rounded-md bg-success/20 text-success hover:bg-success/40"
                                                >
                                                    Connect
                                                </button>
                                            )}
                                            <button type="button" onClick={() => removeMember(p.id)} className="p-1 text-muted-foreground hover:text-foreground hover:bg-destructive/50 rounded-full">
                                                <CloseIcon />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        <hr className="border-border" />

                        {/* Invite & Add Section */}
                        <div className="space-y-3">
                            {/* Only show invite button for existing groups */}
                            {group && (
                                <button
                                    type="button"
                                    onClick={handleInvite}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-success/20 text-success rounded-md hover:bg-success/40 transition-colors"
                                >
                                    <ShareIcon className="h-5 w-5" />
                                    <span>Invite with Link</span>
                                </button>
                            )}
                            {group && group.createdBy === currentUserId && (
                                <div className="space-y-2 bg-overlay/20 p-3 rounded-md">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <label htmlFor="approve-members-toggle" className="block text-sm font-medium text-muted-foreground">Approve new members</label>
                                            <p className="text-xs text-muted-foreground">People who open a link wait for your yes</p>
                                        </div>
                                        <button
                                            type="button"
                                            id="approve-members-toggle"
                                            role="switch"
                                            aria-checked={approveNewMembers}
                                            disabled={linkBusy}
                                            onClick={toggleApproval}
                                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background disabled:opacity-50 ${approveNewMembers ? 'bg-primary' : 'bg-muted'}`}
                                        >
                                            <span
                                                className={`inline-block h-4 w-4 transform rounded-full bg-primary-foreground transition-transform ${approveNewMembers ? 'translate-x-6' : 'translate-x-1'}`}
                                            />
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        disabled={linkBusy}
                                        onClick={handleResetLinks}
                                        className="w-full px-3 py-2 text-sm rounded-md bg-secondary text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
                                    >
                                        Reset invite links
                                    </button>
                                </div>
                            )}
                            {group && canManageMembers && currentMembers.some(p => p.isClaimed === false && p.id !== currentUserId) && (
                                <p className="text-xs text-muted-foreground">
                                    Inviting someone you added by name? Tap Connect next to their name instead, so they keep their expenses.
                                </p>
                            )}

                            {canManageMembers && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => setShowAddMemberModal(true)}
                                        className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-primary/20 text-primary rounded-md hover:bg-primary/90/40 transition-colors"
                                    >
                                        <PlusIcon className="h-5 w-5" />
                                        <span>Add New Member</span>
                                    </button>

                                    <h4 className="text-sm font-medium text-muted-foreground pt-2">Add unclaimed contacts</h4>
                                    <div className="space-y-2">
                                        {availableContacts.filter(p => !p.isClaimed).map(p => (
                                            <div key={p.id} className="flex items-center justify-between bg-foreground/5 p-2 rounded-md">
                                                <div className="flex items-center gap-3">
                                                    <Avatar id={p.id} name={p.name} avatarUrl={p.avatarUrl} size="md" />
                                                    <span className="font-medium">{p.name}</span>
                                                </div>
                                                <button type="button" onClick={() => addMember(p.id)} className="p-1 text-muted-foreground hover:text-foreground hover:bg-primary/90/50 rounded-full">
                                                    <PlusIcon className="h-5 w-5" />
                                                </button>
                                            </div>
                                        ))}
                                        {availableContacts.filter(p => !p.isClaimed).length === 0 && (
                                            <p className="text-xs text-muted-foreground text-center py-2">Use an invite link for registered users.</p>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>

                    </div>
                </form>
            </BaseModal>
            <MemberInviteModal
                open={showAddMemberModal}
                groupId={group?.id}
                currentUserId={currentUserId}
                existingPeople={localPeople}
                onClose={() => setShowAddMemberModal(false)}
                onQueueInvite={(invite) => {
                    setPendingInvites(prev => prev.some(item => item.email === invite.email) ? prev : [...prev, invite]);
                    setShowAddMemberModal(false);
                }}
                onAdded={(person, linkEmail) => {
                    if (linkEmail) {
                        setPendingInvites(prev => prev.some(item => item.email === linkEmail)
                            ? prev
                            : [...prev, { name: person.name, email: linkEmail, personId: person.id }]);
                    }
                    setLocalPeople(prev => [...prev, person]);
                    setMembers(prev => prev.includes(person.id) ? prev : [...prev, person.id]);
                    setShowAddMemberModal(false);
                    // Trigger a refresh in parent component to update modals
                    if (group?.id) {
                        // Force parent to refresh group data
                        setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('groupMemberAdded', {
                                detail: { groupId: group.id, person }
                            }));
                        }, 100);
                    }
                }}
            />

            <BaseModal
                open={!!connectSeat}
                onClose={() => { if (!connectBusy) setConnectSeat(null); }}
                title={connectSeat ? `Connect ${connectSeat.name}` : 'Connect'}
                size="sm"
                description={<span className="text-muted-foreground text-sm">Their expenses stay on the person who accepts. One use, 7 days.</span>}
            >
                <div className="space-y-3 p-4">
                    <label className="block text-sm text-muted-foreground">
                        Email
                        <input
                            type="email"
                            value={connectEmail}
                            onChange={(event) => setConnectEmail(event.target.value)}
                            placeholder="priya@example.com"
                            className="mt-1 w-full bg-overlay/30 border border-border rounded-md px-3 py-2 text-foreground placeholder:text-muted-foreground"
                        />
                    </label>
                    <button
                        type="button"
                        disabled={connectBusy || !!connectUrl}
                        onClick={() => { void handleConnectEmail(); }}
                        className="w-full px-4 py-2 rounded-md bg-primary text-primary-foreground disabled:opacity-50"
                    >
                        Send email
                    </button>
                    <button
                        type="button"
                        disabled={connectBusy}
                        onClick={() => { void handleConnectLink('whatsapp'); }}
                        className="w-full px-4 py-2 rounded-md bg-success text-success-foreground disabled:opacity-50"
                    >
                        Share via WhatsApp
                    </button>
                    <button
                        type="button"
                        disabled={connectBusy}
                        onClick={() => { void handleConnectLink('sms'); }}
                        className="w-full px-4 py-2 rounded-md bg-primary/80 text-primary-foreground disabled:opacity-50"
                    >
                        Share via SMS
                    </button>
                    <button
                        type="button"
                        disabled={connectBusy}
                        onClick={() => { void handleConnectLink('copy'); }}
                        className="w-full px-4 py-2 rounded-md bg-muted text-foreground disabled:opacity-50"
                    >
                        Copy link
                    </button>
                </div>
            </BaseModal>

            {/* Share Modal */}
            <BaseModal
                open={isShareModalOpen}
                onClose={() => {
                    setIsShareModalOpen(false);
                    setShareData(null);
                }}
                title="Share Invite Link"
                size="sm"
                description={<span className="text-muted-foreground text-sm">Choose how to share the invite link</span>}
            >
                <div className="space-y-3 p-4">
                    {/* WhatsApp Button */}
                    <button
                        type="button"
                        onClick={handleWhatsAppShare}
                        className="w-full flex items-center gap-3 p-4 bg-success hover:bg-success/90 text-success-foreground rounded-lg transition-colors"
                    >
                        <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                        </svg>
                        <span className="font-medium">Share via WhatsApp</span>
                    </button>

                    {/* SMS Button */}
                    <button
                        type="button"
                        onClick={handleSMSShare}
                        className="w-full flex items-center gap-3 p-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors"
                    >
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                        </svg>
                        <span className="font-medium">Share via SMS</span>
                    </button>

                    {/* Copy Link Button */}
                    <button
                        type="button"
                        onClick={handleCopyLink}
                        className="w-full flex items-center gap-3 p-4 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors"
                    >
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                        <span className="font-medium">Copy Link</span>
                    </button>

                    {/* Native Share Button (if supported) */}
                    {navigator.share && (
                        <button
                            type="button"
                            onClick={handleNativeShare}
                            className="w-full flex items-center gap-3 p-4 bg-muted hover:bg-muted text-foreground rounded-lg transition-colors"
                        >
                            <ShareIcon className="w-6 h-6" />
                            <span className="font-medium">More Options</span>
                        </button>
                    )}

                    {/* Link Preview */}
                    <div className="mt-4 p-3 bg-foreground/5 rounded-lg">
                        <p className="text-xs text-muted-foreground mb-1">Invite Link:</p>
                        <p className="text-sm text-foreground break-all font-mono">{shareData?.url}</p>
                        <p className="text-xs text-muted-foreground mt-2">Link expires in 30 days</p>
                    </div>
                </div>
            </BaseModal>
        </>
    );
};

export default GroupFormModal;
