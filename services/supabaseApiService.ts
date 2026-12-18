function assertAffected(data: unknown[] | null, message: string): void {
  if (!data || data.length === 0) {
    throw new Error(message);
  }
}

// Unarchive a group (set is_archived to false)
export const unarchiveGroup = async (groupId: string): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('groups')
    .update({ is_archived: false })
    .eq('id', groupId)
    .select('id');
  if (error) throw error;
  assertAffected(data, 'Could not unarchive this group.');
  return { success: true };
};
// Delete only through the server-side settlement and ownership check.
export const deleteGroup = async (groupId: string): Promise<{ success: boolean }> => {
  const { error } = await supabase.rpc('delete_group', { p_group_id: groupId });
  if (error) throw error;
  return { success: true };
};

export const leaveGroup = async (groupId: string): Promise<{ success: boolean }> => {
  const { error } = await supabase.rpc('leave_group', { p_group_id: groupId });
  if (error) throw error;
  return { success: true };
};

// Archive a group (for non-owners, only if their balance is zero and all settled)
export const archiveGroup = async (groupId: string, userId: string, isOwner: boolean, userSettled: boolean, allSettled: boolean): Promise<{ success: boolean }> => {
  if (isOwner) throw new Error('Owner cannot archive, only delete.');
  if (!userSettled) throw new Error('You must settle your balance before archiving.');
  if (!allSettled) throw new Error('All balances must be settled before archiving.');
  // Mark group as archived for this user (add to archived_groups table or set is_archived for user)
  // For simplicity, set is_archived true on group (if all members archive, owner can delete)
  const { data, error } = await supabase
    .from('groups')
    .update({ is_archived: true })
    .eq('id', groupId)
    .select('id');
  if (error) throw error;
  assertAffected(data, 'Could not archive this group.');
  return { success: true };
};

// Fetch archived groups for settings (only groups where user is a member)
export const getArchivedGroups = async (userId: string): Promise<Group[]> => {
  const { data, error } = await supabase
    .from('groups')
    .select(`
      *,
      group_members!inner(person_id)
    `)
    .eq('is_archived', true)
    .eq('group_members.person_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const groups = await Promise.all((data || []).map(dbGroup => transformDbGroupToAppGroup(dbGroup)));
  return groups;
};
import { supabase } from '../lib/supabase';
import { Group, Transaction, TransactionChange, ExpenseComment, RecurringExpense, RecurringFrequency, PaymentSource, Person, GroupType, SplitParticipant, Payer } from '../types';
import type { DbGroup, DbTransaction, DbPaymentSource, DbPerson } from '../lib/supabase';
import type { Json } from '../lib/database.types';
import * as emailService from './emailService';
import { assertExactMoneyFields, isCentExact, toMinorUnits } from '../utils/money';
import { postgrestTimestamptz } from '../utils/timestamptz';
import { storedTransactionMatchesUpdate } from '../lib/expenseMatch';
import { randomId } from '../lib/uuid';
import { fetchAllPages } from '../utils/fetchAllPages';

const stableJsonStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(stableJsonStringify).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJsonStringify(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

// Helper function to transform database group to app group
const transformDbGroupToAppGroup = async (dbGroup: DbGroup): Promise<Group> => {
  // Get group members
  const { data: memberData, error } = await supabase
    .from('group_members')
    .select('person_id')
    .eq('group_id', dbGroup.id);

  if (error) throw error;

  return {
    id: dbGroup.id,
    name: dbGroup.name,
    currency: dbGroup.currency,
    members: memberData?.map(m => m.person_id) || [],
    groupType: dbGroup.group_type as GroupType,
    tripStartDate: dbGroup.trip_start_date || undefined,
    tripEndDate: dbGroup.trip_end_date || undefined,
    isArchived: dbGroup.is_archived || false,
    createdBy: dbGroup.created_by || undefined,
    enableCuteIcons: (dbGroup as any).enable_cute_icons ?? true,
    approveNewMembers: (dbGroup as any).approve_new_members ?? false,
  };
};

// Helper function to transform database transaction to app transaction
const transformDbTransactionToAppTransaction = (dbTransaction: DbTransaction): Transaction => {
  const participants = (dbTransaction.split_participants as unknown as SplitParticipant[]) || [];
  const payers = (dbTransaction as any).payers as Payer[] | undefined;

  // Transform payers if they exist
  let appPayers: Payer[] | undefined = undefined;
  if (Array.isArray(payers) && payers.length > 0) {
    appPayers = payers.map(p => ({
      personId: p.personId,
      amount: Number(p.amount)
    }));
  }

  return {
    id: dbTransaction.id,
    groupId: dbTransaction.group_id,
    description: dbTransaction.description,
    amount: Number(dbTransaction.amount),
    paidById: dbTransaction.paid_by_id, // Primary payer for BC
    payers: appPayers,
    date: dbTransaction.date,
    tag: dbTransaction.tag as Transaction['tag'],
    paymentSourceId: dbTransaction.payment_source_id ?? undefined,
    comment: dbTransaction.comment ?? undefined,
    type: (dbTransaction.type as Transaction['type']) || 'expense',
    updatedAt: dbTransaction.updated_at ?? undefined,
    createdBy: dbTransaction.created_by ?? undefined,
    createdAt: dbTransaction.created_at ?? undefined,
    recurringId: (dbTransaction as { recurring_id?: string | null }).recurring_id ?? undefined,
    split: {
      mode: dbTransaction.split_mode as Transaction['split']['mode'],
      participants,
    },
  };
};

// Helper function to transform database payment source to app payment source
const transformDbPaymentSourceToAppPaymentSource = (dbPaymentSource: DbPaymentSource): PaymentSource => {
  return {
    id: dbPaymentSource.id,
    name: dbPaymentSource.name,
    type: dbPaymentSource.type as PaymentSource['type'],
    details: (dbPaymentSource.details as unknown as PaymentSource['details']) || undefined,
    isActive: dbPaymentSource.is_active ?? true,
  };
};

// Helper function to transform database person to app person
const transformDbPersonToAppPerson = (dbPerson: DbPerson): Person => {
  const authUserId = (dbPerson as any)?.auth_user_id ?? (dbPerson as any)?.clerk_user_id ?? null;
  return {
    id: dbPerson.id,
    name: (dbPerson as any).name,
    avatarUrl: (dbPerson as any).avatar_url,
    email: (dbPerson as any).email ?? undefined,
    authUserId: authUserId || undefined,
    isClaimed: (dbPerson as any).is_claimed ?? false,
    source: (dbPerson as any).source ?? 'manual',
  };
};

// GROUPS API
export const getGroups = async (personId?: string): Promise<Group[]> => {
  let query = supabase
    .from('groups')
    .select('*')
    .order('created_at', { ascending: false });

  // If personId is provided, only return groups where the person is a member
  if (personId) {
    query = supabase
      .from('groups')
      .select(`
        *,
        group_members!inner(person_id)
      `)
      .eq('group_members.person_id', personId)
      .order('created_at', { ascending: false });
  }

  const { data, error } = await query;
  if (error) throw error;

  // Transform each group and get its members
  const groups = await Promise.all(
    (data || []).map(async dbGroup => {
      const g = await transformDbGroupToAppGroup(dbGroup);
      return g;
    })
  );

  return groups;
};

export const addGroup = async (groupData: Omit<Group, 'id'>, personId?: string): Promise<Group> => {
  if (!personId) {
    throw new Error('Cannot create a group without a creator person id.');
  }

  const { data: groupResult, error: groupError } = await supabase.rpc('create_my_group', {
    p_name: groupData.name,
    p_currency: groupData.currency,
    p_group_type: groupData.groupType,
    p_trip_start: groupData.tripStartDate || null,
    p_trip_end: groupData.tripEndDate || null,
    p_enable_cute_icons: groupData.enableCuteIcons ?? true,
  });

  if (groupError) throw groupError;
  const created = Array.isArray(groupResult) ? groupResult[0] : groupResult;
  if (!created?.id) {
    throw new Error('Group was not created.');
  }

  // Include the creator as a member and other members
  const membersToAdd = [...groupData.members];
  if (personId && !membersToAdd.includes(personId)) {
    membersToAdd.push(personId);
  }

  // Insert group members - Filter out empty/invalid UUIDs
  const validMembers = membersToAdd.filter(
    memberId => memberId && memberId.trim() !== '' && memberId !== personId
  );

  if (validMembers.length > 0) {
    const { data: insertedMembers, error: membersError } = await supabase
      .from('group_members')
      .insert(
        validMembers.map(memberId => ({
          group_id: created.id,
          person_id: memberId,
        }))
      )
      .select('person_id');

    if (membersError) {
      console.error('❌ Failed to add group members:', membersError);
      throw membersError;
    }
    if ((insertedMembers?.length ?? 0) !== validMembers.length) {
      throw new Error('Could not add one or more group members.');
    }
    console.log('✅ Successfully added members to group');
  } else {
    console.warn('⚠️ No members to add to group!');
  }

  return await transformDbGroupToAppGroup(created);
};

export const updateGroup = async (
  groupId: string,
  groupData: Omit<Group, 'id'>,
  loadedMembers: string[] = groupData.members,
): Promise<Group> => {
  const updateData: any = {
    name: groupData.name,
    currency: groupData.currency,
    group_type: groupData.groupType,
    trip_start_date: groupData.tripStartDate || null,
    trip_end_date: groupData.tripEndDate || null,
    enable_cute_icons: groupData.enableCuteIcons ?? true,
  };

  const { data: groupResult, error: groupError } = await supabase
    .from('groups')
    .update(updateData)
    .eq('id', groupId)
    .select()
    .single();

  if (groupError) {
    console.error('Detailed error:', groupError);
    throw new Error(`Database error: ${groupError.message}`);
  }

  const desired = Array.from(new Set((groupData.members || []).filter(Boolean)));
  if (desired.length === 0) {
    throw new Error('A group must have at least one member.');
  }

  const { data: memberRows, error: memberReadError } = await supabase
    .from('group_members')
    .select('person_id')
    .eq('group_id', groupId);
  if (memberReadError) throw memberReadError;

  const current = new Set((memberRows || []).map((r: { person_id: string }) => r.person_id));
  const loaded = new Set((loadedMembers || []).filter(Boolean));
  const desiredSet = new Set(desired);
  const toAdd = desired.filter((id) => !current.has(id));
  const toRemove = [...current].filter((id) => loaded.has(id) && !desiredSet.has(id));

  if (toAdd.length > 0) {
    const { data: insertedMembers, error: membersError } = await supabase
      .from('group_members')
      .insert(toAdd.map((personId) => ({ group_id: groupId, person_id: personId })))
      .select('person_id');
    if (membersError) throw membersError;
    if ((insertedMembers?.length ?? 0) !== toAdd.length) {
      throw new Error('Could not add one or more group members.');
    }
  }

  if (toRemove.length > 0) {
    const { data: deletedMembers, error: deleteError } = await supabase
      .from('group_members')
      .delete()
      .eq('group_id', groupId)
      .in('person_id', toRemove)
      .select('person_id');
    if (deleteError) throw deleteError;
    if ((deletedMembers?.length ?? 0) !== toRemove.length) {
      const { data: remainingMembers, error: remainingError } = await supabase
        .from('group_members')
        .select('person_id')
        .eq('group_id', groupId)
        .in('person_id', toRemove);
      if (remainingError) throw remainingError;
      if (remainingMembers && remainingMembers.length > 0) {
        throw new Error('Could not remove one or more group members.');
      }
    }
  }

  const finalResult = await transformDbGroupToAppGroup(groupResult);
  return finalResult;
};

// Lightweight mapper for groups used in realtime (avoid extra DB queries to keep latency low)
const mapDbGroupRowBasic = (dbGroup: any) => ({
  id: dbGroup.id,
  name: dbGroup.name,
  currency: dbGroup.currency,
  groupType: dbGroup.group_type,
  tripStartDate: dbGroup.trip_start_date || undefined,
  tripEndDate: dbGroup.trip_end_date || undefined,
  isArchived: dbGroup.is_archived || false,
  createdBy: dbGroup.created_by || undefined,
  enableCuteIcons: dbGroup.enable_cute_icons ?? true,
  approveNewMembers: dbGroup.approve_new_members ?? false,
  members: [], // Default empty array - will be populated by full query or transformDbGroupToAppGroup
});

// Private topics. realtime.messages allows authenticated SELECT on these names only.
// Enforcement also needs Realtime Settings → Allow public access OFF.
const PRIVATE_CHANNEL = { config: { private: true as const } };

export const subscribeToGroups = (personId: string, callback: (payload: any) => void) => {
  const onRow = (payload: any) => {
    const basic = mapDbGroupRowBasic(payload.new);
    callback({ ...payload, new: basic });
  };
  const channel = supabase.channel('public:groups', PRIVATE_CHANNEL)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'groups' }, onRow)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'groups' }, onRow)
    .subscribe();
  return channel;
};

// Realtime: Transactions
export const subscribeToTransactions = (
  personId: string,
  callback: (payload: any) => void,
) => {
  const onRow = (payload: any) => {
    const transformedTransaction = transformDbTransactionToAppTransaction(payload.new as DbTransaction);
    callback({ ...payload, new: transformedTransaction });
  };
  const channel = supabase
    .channel('public:transactions', PRIVATE_CHANNEL)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transactions' }, onRow)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'transactions' }, onRow)
    .subscribe();
  return channel;
};

// Realtime: Payment Sources
export const subscribeToPaymentSources = (personId: string, callback: (payload: any) => void) => {
  const onRow = (payload: any) => {
    const transformedPaymentSource = transformDbPaymentSourceToAppPaymentSource(payload.new as DbPaymentSource);
    callback({ ...payload, new: transformedPaymentSource });
  };
  const channel = supabase
    .channel('public:payment_sources', PRIVATE_CHANNEL)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'payment_sources' }, onRow)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'payment_sources' }, onRow)
    .subscribe();
  return channel;
};

// Realtime: People
export const subscribeToPeople = (personId: string, callback: (payload: any) => void) => {
  const onRow = (payload: any) => {
    const transformedPerson = transformDbPersonToAppPerson(payload.new as DbPerson);
    callback({ ...payload, new: transformedPerson });
  };
  const channel = supabase
    .channel('public:people', PRIVATE_CHANNEL)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'people' }, onRow)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'people' }, onRow)
    .subscribe();
  return channel;
};

// Realtime: Group Members (to reflect membership changes in UI)
export const subscribeToGroupMembers = (personId: string, callback: (payload: any) => void) => {
  const channel = supabase
    .channel('public:group_members', PRIVATE_CHANNEL)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_members' }, (payload) => {
      callback(payload);
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'group_members' }, (payload) => {
      callback(payload);
    })
    .subscribe();
  return channel;
};

// TRANSACTIONS API
export const getTransactions = async (personId?: string): Promise<Transaction[]> => {
  // If no personId provided, we can't filter by membership reliably
  if (!personId) {
    const data = await fetchAllPages<DbTransaction>((from, to) =>
      supabase
        .from('transactions')
        .select('*')
        .order('date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to));
    return data.map(transformDbTransactionToAppTransaction);
  }

  // 1. Get all group IDs where this person is a member
  const { data: memberRows, error: memberError } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('person_id', personId);

  if (memberError) {
    console.warn('⚠️ Error fetching group memberships for transactions:', memberError);
    return [];
  }

  if (!memberRows || memberRows.length === 0) {
    console.log('📊 No group memberships found for transactions');
    return [];
  }

  const groupIds = memberRows.map(row => row.group_id);
  console.log('📊 Fetching transactions for groups:', groupIds);

  // 2. Get all transactions for those groups
  // Read in pages: one plain select stops at Supabase's 1,000-row limit,
  // which would leave balances short for busy users.
  let data: DbTransaction[];
  try {
    data = await fetchAllPages<DbTransaction>((from, to) =>
      supabase
        .from('transactions')
        .select('*')
        .in('group_id', groupIds)
        .order('date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to));
  } catch (error) {
    console.error('❌ Error fetching transactions for groups:', error);
    throw error;
  }

  console.log(`📊 Fetched ${data.length} transactions from DB`);

  return data.map(transformDbTransactionToAppTransaction);
};

export const addTransaction = async (
  groupId: string,
  transactionData: Omit<Transaction, 'id' | 'groupId'>,
  transactionId: string = randomId(),
): Promise<Transaction> => {
  const { amount, payers } = assertExactMoneyFields(transactionData.amount, transactionData.payers);
  if (!(amount > 0)) {
    throw new Error('Amount must be at least 0.01.');
  }
  if (transactionData.split.mode === 'unequal') {
    if (transactionData.split.participants.some((participant) => !isCentExact(participant.value))) {
      throw new Error('Unequal split amounts must use no more than 2 decimal places.');
    }
    const splitTotalMinor = transactionData.split.participants.reduce(
      (sum, participant) => sum + toMinorUnits(participant.value),
      0,
    );
    if (splitTotalMinor !== toMinorUnits(amount)) {
      throw new Error('Unequal split amounts must sum exactly to the transaction amount.');
    }
  }
  if (
    transactionData.split.mode === 'percentage' &&
    transactionData.split.participants.reduce((sum, participant) => sum + participant.value, 0) !== 100
  ) {
    throw new Error('Percentage splits must sum exactly to 100.');
  }
  const { data, error } = await supabase
    .from('transactions')
    .insert({
      id: transactionId,
      group_id: groupId,
      description: transactionData.description,
      amount,
      paid_by_id: transactionData.paidById,
      payers: payers as unknown as Json,
      date: transactionData.date,
      tag: transactionData.tag,
      payment_source_id: transactionData.paymentSourceId || null,
      comment: transactionData.comment || null,
      type: transactionData.type ?? 'expense',
      split_mode: transactionData.split.mode,
      split_participants: transactionData.split.participants,
    })
    .select()
    .single();

  if (error) {
    if (error.code !== '23505') throw error;

    const { data: existing, error: existingError } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', transactionId)
      .maybeSingle();

    if (existingError || !existing) throw error;

    const sameWrite =
      existing.group_id === groupId &&
      existing.description === transactionData.description &&
      Number(existing.amount) === amount &&
      existing.paid_by_id === transactionData.paidById &&
      existing.date === transactionData.date &&
      existing.tag === transactionData.tag &&
      existing.payment_source_id === (transactionData.paymentSourceId || null) &&
      existing.comment === (transactionData.comment || null) &&
      existing.type === (transactionData.type ?? 'expense') &&
      existing.split_mode === transactionData.split.mode &&
      stableJsonStringify(existing.split_participants) === stableJsonStringify(transactionData.split.participants) &&
      stableJsonStringify(existing.payers) === stableJsonStringify(payers ?? null);

    if (!sameWrite) {
      throw new Error('Transaction id is already used for a different write.');
    }

    return transformDbTransactionToAppTransaction(existing);
  }

  return transformDbTransactionToAppTransaction(data);
};

export interface SettlementWriteContext {
  transactionId: string;
  expectedPayerBalanceMinor: number;
  expectedReceiverBalanceMinor: number;
}

export const settleUp = async (
  groupId: string,
  transactionData: Omit<Transaction, 'id' | 'groupId'>,
  context: SettlementWriteContext,
): Promise<Transaction> => {
  const amountMinor = Math.round(Number(`${transactionData.amount}e2`));
  if (!(amountMinor > 0)) {
    throw new Error('Settlement amount must be at least 0.01.');
  }

  const receiver = transactionData.split.participants.find(
    (participant) => participant.personId !== transactionData.paidById,
  );
  if (!receiver) {
    throw new Error('Settlement receiver is required.');
  }

  const { data, error } = await supabase
    .rpc('settle_up', {
      p_transaction_id: context.transactionId,
      p_group_id: groupId,
      p_payer_id: transactionData.paidById,
      p_receiver_id: receiver.personId,
      p_amount_minor: amountMinor,
      p_expected_payer_balance_minor: context.expectedPayerBalanceMinor,
      p_expected_receiver_balance_minor: context.expectedReceiverBalanceMinor,
      p_date: transactionData.date,
      p_description: transactionData.description,
      p_payment_source_id: transactionData.paymentSourceId || null,
      p_comment: transactionData.comment || null,
    })
    .single();

  if (error) throw error;
  return transformDbTransactionToAppTransaction(data);
};

export const updateTransaction = async (
  transactionId: string,
  transactionData: Partial<Omit<Transaction, 'id' | 'groupId'>>
): Promise<Transaction> => {
  const updateData: any = {};

  if (transactionData.description !== undefined) updateData.description = transactionData.description;
  if (transactionData.amount !== undefined && transactionData.payers !== undefined) {
    const { amount, payers } = assertExactMoneyFields(transactionData.amount, transactionData.payers);
    if (!(amount > 0)) {
      throw new Error('Amount must be at least 0.01.');
    }
    updateData.amount = amount;
    updateData.payers = payers;
  } else if (transactionData.amount !== undefined) {
    const amount = transactionData.amount;
    if (!isCentExact(amount)) {
      throw new Error('Amount must use no more than 2 decimal places.');
    }
    if (!(amount > 0)) {
      throw new Error('Amount must be at least 0.01.');
    }
    updateData.amount = amount;
    if (transactionData.paidById) {
      updateData.payers = [{ personId: transactionData.paidById, amount }];
    }
  } else if (transactionData.payers !== undefined) {
    if (transactionData.payers.some((payer) => !isCentExact(payer.amount))) {
      throw new Error('Payer amounts must use no more than 2 decimal places.');
    }
    updateData.payers = transactionData.payers;
  }
  if (transactionData.paidById !== undefined) updateData.paid_by_id = transactionData.paidById;
  if (transactionData.date !== undefined) updateData.date = transactionData.date;
  if (transactionData.tag !== undefined) updateData.tag = transactionData.tag;
  if (transactionData.paymentSourceId !== undefined) {
    updateData.payment_source_id = transactionData.paymentSourceId || null;
  }
  if (transactionData.comment !== undefined) updateData.comment = transactionData.comment;
  if (transactionData.type !== undefined) updateData.type = transactionData.type;
  if (transactionData.split !== undefined) {
    if (
      transactionData.split.mode === 'unequal' &&
      transactionData.split.participants.some((participant) => !isCentExact(participant.value))
    ) {
      throw new Error('Unequal split amounts must use no more than 2 decimal places.');
    }
    if (
      transactionData.split.mode === 'percentage' &&
      transactionData.split.participants.reduce((sum, participant) => sum + participant.value, 0) !== 100
    ) {
      throw new Error('Percentage splits must sum exactly to 100.');
    }
    updateData.split_mode = transactionData.split.mode;
    updateData.split_participants = transactionData.split.participants;
  }

  let query = supabase
    .from('transactions')
    .update(updateData)
    .eq('id', transactionId);
  if (transactionData.updatedAt) {
    query = query.eq('updated_at', postgrestTimestamptz(transactionData.updatedAt));
  }
  const { data, error } = await query.select().single();

  if (error || !data) {
    if (error && error.code !== 'PGRST116') {
      throw new Error(error.message || 'Could not save this expense.');
    }
    const { data: still } = await supabase
      .from('transactions')
      .select('*')
      .eq('id', transactionId)
      .maybeSingle();
    if (still && storedTransactionMatchesUpdate(still as Record<string, unknown>, updateData)) {
      return transformDbTransactionToAppTransaction(still);
    }
    if (still) {
      throw new Error('This expense was changed by someone else. Reload and try again.');
    }
    throw new Error('This expense is no longer available.');
  }

  const updated = transformDbTransactionToAppTransaction(data);
  return updated;
};

const TAG_EMOJIS: Record<string, string> = {
  Food: '🍔', Groceries: '🛒', Transport: '🚕', Travel: '✈️',
  Housing: '🏠', Utilities: '💡', Entertainment: '🎬',
  Shopping: '🛍️', Health: '💊', Other: '📝',
};

/** Edits made to one transaction, newest first. Empty if none were logged. */
export const getTransactionHistory = async (transactionId: string): Promise<TransactionChange[]> => {
  const { data, error } = await supabase
    .from('transaction_history')
    .select('id, transaction_id, changed_by, changed_at, old_values, new_values')
    .eq('transaction_id', transactionId)
    .order('changed_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    transactionId: row.transaction_id,
    changedBy: row.changed_by ?? undefined,
    changedAt: row.changed_at,
    oldValues: (row.old_values ?? {}) as Record<string, unknown>,
    newValues: (row.new_values ?? {}) as Record<string, unknown>,
  }));
};

/** Repeat an expense every week, month or year. It becomes the first copy. */
export const startRecurringExpense = async (
  transactionId: string,
  frequency: RecurringFrequency,
): Promise<string> => {
  const { data, error } = await supabase.rpc('start_recurring_expense', {
    p_transaction_id: transactionId,
    p_frequency: frequency,
  });
  if (error) throw error;
  return String(data);
};

/** Stop a repeating expense. Copies already added stay. */
export const stopRecurringExpense = async (recurringId: string): Promise<void> => {
  const { error } = await supabase.rpc('stop_recurring_expense', { p_recurring_id: recurringId });
  if (error) throw error;
};

/** Add the repeating expenses that have come due in a group. Returns how many were added. */
export const postDueRecurringExpenses = async (groupId: string): Promise<number> => {
  const { data, error } = await supabase.rpc('post_due_recurring_expenses', { p_group_id: groupId });
  if (error) throw error;
  return Number(data ?? 0);
};

/** Repeating expenses in a group, the running ones first. */
export const getRecurringExpenses = async (groupId: string): Promise<RecurringExpense[]> => {
  const { data, error } = await supabase
    .from('recurring_expenses')
    .select('id, group_id, created_by, description, amount, paid_by_id, frequency, start_date, next_date, active, stopped_reason')
    .eq('group_id', groupId)
    .order('active', { ascending: false })
    .order('next_date', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    groupId: row.group_id,
    createdBy: row.created_by ?? undefined,
    description: row.description,
    amount: Number(row.amount),
    paidById: row.paid_by_id,
    frequency: row.frequency as RecurringFrequency,
    startDate: row.start_date,
    nextDate: row.next_date,
    active: row.active,
    stoppedReason: row.stopped_reason ?? undefined,
  }));
};

export const batchApplyEmojisToGroupTransactions = async (groupId: string): Promise<void> => {
  const { data, error } = await supabase
    .from('transactions')
    .select('id, description, tag')
    .eq('group_id', groupId);
  if (error) throw error;

  const toUpdate = (data || []).filter(t => !/\p{Emoji}/u.test(t.description ?? ''));

  for (const t of toUpdate) {
    const icon = TAG_EMOJIS[t.tag] ?? '📝';
    const { data: updatedRows, error: upErr } = await supabase
      .from('transactions')
      .update({ description: `${t.description} ${icon}` })
      .eq('id', t.id)
      .select('id');
    if (upErr) throw upErr;
    assertAffected(updatedRows, `Could not update transaction ${t.id}.`);
  }
};

export const deleteTransaction = async (transactionId: string): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('transactions')
    .delete()
    .eq('id', transactionId)
    .select('id');

  if (error) throw error;
  if (!data || data.length === 0) {
    const { data: existing, error: existingError } = await supabase
      .from('transactions')
      .select('id')
      .eq('id', transactionId);
    if (existingError) throw existingError;
    if (existing && existing.length > 0) {
      throw new Error('Could not delete this transaction.');
    }
  }

  return { success: true };
};

// PAYMENT SOURCES API
export const getPaymentSources = async (personId?: string): Promise<PaymentSource[]> => {
  let query = supabase
    .from('payment_sources')
    .select('*')
    .order('created_at', { ascending: false });

  // If personId is provided, filter payment sources by user
  if (personId) {
    query = query.eq('user_id', personId);
  }

  const { data, error } = await query;
  if (error) throw error;

  const sources = (data || []).map(transformDbPaymentSourceToAppPaymentSource);
  if (!personId || sources.some((source) => source.type === 'Cash' && source.isActive !== false)) {
    return sources;
  }

  const cash = await addPaymentSource({ name: 'Cash', type: 'Cash', isActive: true }, personId);
  return [cash, ...sources];
};

export const addPaymentSource = async (
  sourceData: Omit<PaymentSource, 'id'>,
  personId?: string
): Promise<PaymentSource> => {
  const { data, error } = await supabase
    .from('payment_sources')
    .insert({
      name: sourceData.name,
      type: sourceData.type,
      details: sourceData.details ? JSON.parse(JSON.stringify(sourceData.details)) : null,
      user_id: personId || null,
    })
    .select()
    .single();

  if (error) throw error;

  return transformDbPaymentSourceToAppPaymentSource(data);
};

export const deletePaymentSource = async (paymentSourceId: string): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('payment_sources')
    .delete()
    .eq('id', paymentSourceId)
    .select('id');

  if (error) throw error;
  if (!data || data.length === 0) {
    const { data: existing, error: existingError } = await supabase
      .from('payment_sources')
      .select('id')
      .eq('id', paymentSourceId);
    if (existingError) throw existingError;
    if (existing && existing.length > 0) {
      throw new Error('Could not delete this payment source.');
    }
  }

  return { success: true };
};

export const archivePaymentSource = async (paymentSourceId: string): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('payment_sources')
    .update({ is_active: false })
    .eq('id', paymentSourceId)
    .select('id');

  if (error) throw error;
  assertAffected(data, 'Could not archive this payment source.');

  return { success: true };
};

// PEOPLE API (bonus - you might want to manage people)
export const getPeople = async (personId?: string): Promise<Person[]> => {
  // If no personId provided, return empty array
  if (!personId) {
    return [];
  }

  // SIMPLIFIED APPROACH: Get all group IDs where the current user is a member
  const { data: myGroups, error: groupError } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('person_id', personId);

  if (groupError) {
    console.error('Error fetching user groups:', groupError);
    return [];
  }

  // If user is not in any groups, return empty array
  if (!myGroups || myGroups.length === 0) {
    return [];
  }

  const groupIds = myGroups.map(g => g.group_id);

  // Get all people who are members of those groups
  const { data: groupMembersData, error: membersError } = await supabase
    .from('group_members')
    .select('person_id')
    .in('group_id', groupIds);

  if (membersError) {
    console.error('Error fetching group members:', membersError);
    return [];
  }

  // Get unique person IDs
  const uniquePersonIds = [...new Set(groupMembersData?.map(m => m.person_id) || [])];

  // If no other people in any groups, return empty array
  if (uniquePersonIds.length === 0) {
    return [];
  }

  // Fetch all those people's details
  const { data: peopleData, error: peopleError } = await supabase
    .from('people')
    .select('*')
    .in('id', uniquePersonIds);

  if (peopleError) {
    console.error('Error fetching people details:', peopleError);
    return [];
  }

  const people = (peopleData || []).map(transformDbPersonToAppPerson);
  return people;
};

export const addPerson = async (personData: Omit<Person, 'id'>): Promise<Person> => {
  // SECURITY DEFINER RPC — INSERT ... RETURNING is blocked by people SELECT RLS
  // (i_can_see_person does not include a brand-new unclaimed row).
  const avatarUrl = (personData.avatarUrl ?? '').trim();
  const { data, error } = await supabase.rpc('create_unclaimed_person', {
    p_name: personData.name,
    p_email: personData.email ?? null,
    p_avatar_url: avatarUrl,
  });

  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('Failed to create person');
  return transformDbPersonToAppPerson(row);
};

export const findPersonByEmail = async (email: string): Promise<Person | null> => {
  // SECURITY DEFINER RPC — exact email match with a minimal invite-safe response.
  const { data, error } = await supabase.rpc('find_person_by_email', {
    p_email: email.toLowerCase().trim(),
  });

  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    avatarUrl: '',
    isClaimed: row.is_claimed,
  };
};

// USER MANAGEMENT
export const ensureUserExists = async (_authUserId: string, userName: string, userEmail: string): Promise<Person> => {
  // Identity is taken from the JWT inside the RPC (_authUserId is not trusted).
  const { data, error } = await supabase.rpc('ensure_my_person', {
    p_name: userName || (userEmail ? userEmail.split('@')[0] : 'User'),
    p_email: userEmail ? userEmail.trim().toLowerCase() : null,
  });

  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('ensure_my_person returned no person.');
  return transformDbPersonToAppPerson(row);
};

// ============================================================================
// INVITE SYSTEM API FUNCTIONS - NOW ENABLED
// ============================================================================
// TypeScript types have been regenerated and include group_invites and email_invites tables

import {
  GroupInvite,
  EmailInvite,
  CreateInviteRequest,
  CreateInviteResponse,
  InvitePreview,
  InvitePreviewGroup,
  ValidateInviteResponse,
  AcceptInviteRequest,
  AcceptInviteResponse,
  SeatClaim,
  MyJoinRequest,
} from '../types';

// Helper function to generate secure random invite token
const generateInviteToken = (): string => {
  // Generate 32-character URL-safe token
  const array = new Uint8Array(24);
  crypto.getRandomValues(array);
  return btoa(String.fromCharCode(...array))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
};

// Transform database invite to app invite
const transformDbInviteToAppInvite = (dbInvite: any): GroupInvite => ({
  id: dbInvite.id,
  groupId: dbInvite.group_id,
  inviteToken: dbInvite.invite_token,
  invitedBy: dbInvite.invited_by,
  expiresAt: dbInvite.expires_at,
  maxUses: dbInvite.max_uses,
  currentUses: dbInvite.current_uses,
  isActive: dbInvite.is_active,
  createdAt: dbInvite.created_at,
  updatedAt: dbInvite.updated_at,
});

// Transform database email invite to app email invite
const transformDbEmailInviteToAppEmailInvite = (dbEmailInvite: any): EmailInvite => ({
  id: dbEmailInvite.id,
  groupId: dbEmailInvite.group_id,
  groupInviteId: dbEmailInvite.group_invite_id,
  email: dbEmailInvite.email,
  invitedBy: dbEmailInvite.invited_by,
  sentAt: dbEmailInvite.sent_at,
  mailersendMessageId: dbEmailInvite.mailersend_message_id,
  mailersendStatus: dbEmailInvite.mailersend_status,
  status: dbEmailInvite.status,
  acceptedAt: dbEmailInvite.accepted_at,
  acceptedBy: dbEmailInvite.accepted_by,
  createdAt: dbEmailInvite.created_at,
});

/**
 * Create a new invite link for a group
 */
export const createGroupInvite = async (request: CreateInviteRequest & { invitedBy: string }): Promise<CreateInviteResponse> => {
  const { groupId, emails, maxUses, expiresInDays = 7, invitedBy, forPersonId } = request;

  // Check if user has permission to create invite (must be group member)
  const { data: membership } = await supabase
    .from('group_members')
    .select('id')
    .eq('group_id', groupId)
    .eq('person_id', invitedBy)
    .single();

  if (!membership) {
    throw new Error('You must be a group member to create invites');
  }

  let groupName = '';
  let inviterName = '';
  if (emails && emails.length > 0) {
    const { data: groupData } = await supabase
      .from('groups')
      .select('name')
      .eq('id', groupId)
      .single();
    const { data: inviterData } = await supabase
      .from('people')
      .select('name')
      .eq('id', invitedBy)
      .single();
    groupName = groupData?.name || '';
    inviterName = inviterData?.name || '';
    if (!groupName || !inviterName) {
      throw new Error('Could not send the invite. Nothing was saved.');
    }
  }

  // Generate unique invite token
  const inviteToken = generateInviteToken();
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + expiresInDays);

  // Create group invite
  const { data: inviteData, error: inviteError } = await supabase
    .from('group_invites')
    .insert({
      group_id: groupId,
      invite_token: inviteToken,
      invited_by: invitedBy,
      expires_at: expiresAt.toISOString(),
      max_uses: maxUses,
      current_uses: 0,
      is_active: true,
      for_person_id: forPersonId ?? null,
    })
    .select()
    .single();

  if (inviteError) throw inviteError;

  const invite = transformDbInviteToAppInvite(inviteData);
  const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : emailService.PUBLIC_INVITE_ORIGIN}/invite/${inviteToken}`;
  const mailedUrl = emailService.inviteLink(inviteToken);

  const discardUnsentInvite = async () => {
    await supabase.from('email_invites').delete().eq('group_invite_id', invite.id);
    await supabase.from('group_invites').delete().eq('id', invite.id);
  };

  // If emails provided, create email invites and send emails
  let emailInvites: EmailInvite[] = [];
  if (emails && emails.length > 0) {
    try {
      const emailInvitePromises = emails.map(async (email) => {
        const { data: emailInviteData, error: emailError } = await supabase
          .from('email_invites')
          .insert({
            group_id: groupId,
            group_invite_id: invite.id,
            email: email.toLowerCase().trim(),
            invited_by: invitedBy,
          })
          .select()
          .single();

        if (emailError) throw emailError;

        const sent = await emailService.sendGroupInviteEmail({
          emailInviteId: emailInviteData.id,
          inviteeEmail: email,
          inviterName,
          groupName,
          inviteUrl: mailedUrl,
          expiresInDays,
        });
        if (!sent.success) {
          throw new Error(sent.error || 'Could not send the invite email.');
        }

        return transformDbEmailInviteToAppEmailInvite(emailInviteData);
      });

      emailInvites = await Promise.all(emailInvitePromises);
    } catch (err) {
      await discardUnsentInvite();
      const reason = err instanceof Error ? err.message : '';
      if (reason === 'Email is not configured on server') {
        throw new Error('Invite email is not set up yet. Nothing was saved.');
      }
      if (reason && reason !== 'Failed to send email') {
        throw new Error(`${reason} Nothing was saved.`);
      }
      throw new Error('Could not send the invite. Nothing was saved.');
    }
  }

  return {
    invite,
    inviteUrl: shareUrl,
    emailInvites: emailInvites.length > 0 ? emailInvites : undefined,
  };
};

/**
 * Validate an invite token via SECURITY DEFINER RPC (exact token match).
 * Works for anon (pre-auth invite landing) without open SELECT on group_invites.
 */
export const validateInvite = async (inviteToken: string): Promise<ValidateInviteResponse> => {
  const { data, error } = await supabase.rpc('get_invite_preview', {
    p_token: inviteToken,
  });

  if (error) {
    console.warn('get_invite_preview failed:', error.message);
    return { isValid: false, error: 'Invite not found or expired' };
  }

  const payload = (typeof data === 'string' ? JSON.parse(data) : data) as {
    is_valid?: boolean;
    error?: string;
    invite?: { expires_at?: string | null; max_uses?: number | null; current_uses?: number };
    group?: { id?: string; name?: string; currency?: string; group_type?: string; approve_new_members?: boolean };
    inviter?: { name?: string } | null;
    owner_name?: string | null;
    seat_name?: string | null;
    open_seats?: { id?: string; name?: string }[] | null;
  } | null;

  if (!payload?.is_valid || !payload.invite || !payload.group) {
    return {
      isValid: false,
      error: payload?.error || 'Invite not found or expired',
    };
  }

  const invite: InvitePreview = {
    expiresAt: payload.invite.expires_at ?? null,
    maxUses: payload.invite.max_uses ?? null,
    currentUses: Number(payload.invite.current_uses ?? 0),
  };
  const group: InvitePreviewGroup = {
    id: String(payload.group.id),
    name: String(payload.group.name ?? ''),
    currency: payload.group.currency,
    groupType: payload.group.group_type as GroupType | undefined,
    approveNewMembers: Boolean(payload.group.approve_new_members),
  };

  const inviter = payload.inviter?.name
    ? {
        name: String(payload.inviter.name || ''),
      }
    : undefined;

  return {
    isValid: true,
    invite,
    group,
    inviter,
    ownerName: payload.owner_name ? String(payload.owner_name) : undefined,
    seatName: payload.seat_name ? String(payload.seat_name) : undefined,
    openSeats: Array.isArray(payload.open_seats)
      ? payload.open_seats
          .filter((s) => s?.id)
          .map((s) => ({ id: String(s.id), name: String(s.name ?? '') }))
      : undefined,
  };
};

/**
 * Join a group through its one door, join_group (SECURITY DEFINER).
 * Membership is bound to the JWT subject (not client-supplied personId alone).
 * Call this only after the joiner confirms on the join screen.
 */
export const acceptInvite = async (request: AcceptInviteRequest): Promise<AcceptInviteResponse> => {
  const { inviteToken, seatId } = request;

  const { data, error } = await supabase.rpc('join_group', {
    p_token: inviteToken,
    ...(seatId ? { p_name_id: seatId } : {}),
  });

  if (error) {
    console.warn('join_group failed:', error.message);
    return { success: false, error: error.message || 'Failed to join group' };
  }

  const payload = (typeof data === 'string' ? JSON.parse(data) : data) as {
    success?: boolean;
    error?: string;
    group_id?: string;
    group_name?: string;
    already_member?: boolean;
    pending?: boolean;
    reason?: 'name_pick' | 'approval' | 'removed';
  } | null;

  if (!payload?.success) {
    return {
      success: false,
      error: payload?.error || 'Failed to join group',
    };
  }

  // Seat request: the joiner is not a member until the group owner approves.
  if (payload.pending) {
    return {
      success: true,
      pending: true,
      pendingReason: payload.reason,
      group: payload.group_id
        ? ({ id: payload.group_id, name: payload.group_name || '', members: [] } as Group)
        : undefined,
    };
  }

  // After accept, multi-use invites may still preview; maxed invites may not.
  // Always prefer RPC group_id so success is not lost when the link deactivates.
  if (payload.group_id) {
    const preview = await validateInvite(inviteToken);
    if (preview.isValid && preview.group) {
      return {
        success: true,
        group: {
          id: preview.group.id,
          name: preview.group.name,
          currency: preview.group.currency || '',
          groupType: preview.group.groupType || 'other',
          members: [],
        },
      };
    }
    return {
      success: true,
      group: {
        id: payload.group_id,
        name: payload.group_name || '',
        members: [],
      } as Group,
    };
  }

  return { success: true };
};

const parseRpcJson = <T>(data: unknown): T | null =>
  (typeof data === 'string' ? JSON.parse(data) : data) as T | null;

/**
 * Pending "that's me" requests for name-only members of a group.
 * Owner only: the RPC returns an empty list for anyone else.
 */
export const listGroupSeatClaims = async (groupId: string): Promise<SeatClaim[]> => {
  const { data, error } = await supabase.rpc('list_group_seat_claims', { p_group_id: groupId });
  if (error) throw error;
  const rows = parseRpcJson<Array<Record<string, unknown>>>(data) ?? [];
  return rows.map((r) => ({
    id: String(r.id),
    seatPersonId: r.seat_person_id ? String(r.seat_person_id) : undefined,
    seatName: r.seat_name ? String(r.seat_name) : undefined,
    wasRemoved: Boolean(r.was_removed),
    claimantPersonId: String(r.claimant_person_id),
    claimantName: String(r.claimant_name ?? ''),
    claimantEmail: r.claimant_email ? String(r.claimant_email) : undefined,
    createdAt: String(r.created_at ?? ''),
  }));
};

const runSeatClaimRpc = async (
  fn: 'approve_group_seat_claim' | 'reject_group_seat_claim',
  claimId: string,
): Promise<{ success: boolean; error?: string }> => {
  const { data, error } = await supabase.rpc(fn, { p_claim_id: claimId });
  if (error) return { success: false, error: error.message };
  const payload = parseRpcJson<{ success?: boolean; error?: string }>(data);
  return payload?.success
    ? { success: true }
    : { success: false, error: payload?.error || 'Something went wrong' };
};

/** Owner approves: the joiner takes over the name-only member and their expenses. */
export const approveGroupSeatClaim = (claimId: string) =>
  runSeatClaimRpc('approve_group_seat_claim', claimId);

/** Owner declines the request. The joiner is not added and is told. */
export const rejectGroupSeatClaim = (claimId: string) =>
  runSeatClaimRpc('reject_group_seat_claim', claimId);

/** The signed-in user's own join requests, pending or declined. */
export const getMyJoinRequests = async (): Promise<MyJoinRequest[]> => {
  const { data, error } = await supabase.rpc('my_join_requests');
  if (error) throw error;
  const rows = parseRpcJson<Array<Record<string, unknown>>>(data) ?? [];
  return rows.map((r) => ({
    id: String(r.id),
    groupId: String(r.group_id),
    groupName: String(r.group_name ?? ''),
    status: r.status === 'declined' ? 'declined' : 'pending',
  }));
};

/** Cancel one's own request, or clear a declined one once it has been shown. */
export const dismissJoinRequest = async (requestId: string): Promise<void> => {
  const { error } = await supabase.rpc('dismiss_join_request', { p_request_id: requestId });
  if (error) throw error;
};

type OwnerRpcResult = { data: unknown; error: { message: string } | null };

const readOwnerRpc = ({ data, error }: OwnerRpcResult): { success: boolean; error?: string } => {
  if (error) return { success: false, error: error.message };
  const payload = parseRpcJson<{ success?: boolean; error?: string }>(data);
  return payload?.success
    ? { success: true }
    : { success: false, error: payload?.error || 'Something went wrong' };
};

/** Owner switches off every invite link of the group. */
export const resetGroupLinks = async (groupId: string) =>
  readOwnerRpc(await supabase.rpc('reset_group_links', { p_group_id: groupId }));

/** Owner turns "approve new members" on or off. */
export const setGroupJoinApproval = async (groupId: string, required: boolean) =>
  readOwnerRpc(
    await supabase.rpc('set_group_join_approval', { p_group_id: groupId, p_required: required }),
  );

/**
 * Deactivate an invite
 */
export const deactivateInvite = async (inviteId: string): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('group_invites')
    .update({
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', inviteId)
    .select('id');

  if (error) throw error;
  if (!data || data.length === 0) {
    const { data: existing, error: existingError } = await supabase
      .from('group_invites')
      .select('id')
      .eq('id', inviteId);
    if (existingError) throw existingError;
    if (existing && existing.length > 0) {
      throw new Error('Could not deactivate this invite.');
    }
  }
  return { success: true };
};

// Update user avatar
export const updateUserAvatar = async (personId: string, avatarUrl: string | null): Promise<{ success: boolean }> => {
  const { data, error } = await supabase
    .from('people')
    .update({ avatar_url: avatarUrl ?? '' }) // null → '' to satisfy NOT NULL constraint; Avatar component shows initials for empty string
    .eq('id', personId)
    .select('id');

  if (error) {
    console.error('Error updating avatar:', error);
    throw error;
  }
  assertAffected(data, 'Could not update this profile picture.');
  return { success: true };
};

// Update person details (name, email)
export const updatePerson = async (personId: string, updates: Partial<Person>): Promise<Person> => {
  const dbUpdates: Record<string, unknown> = {};
  if (updates.name !== undefined) dbUpdates.name = updates.name;
  if (updates.email !== undefined) dbUpdates.email = updates.email || null;

  const { data, error } = await supabase
    .from('people')
    .update(dbUpdates)
    .eq('id', personId)
    .select()
    .single();

  if (error) throw error;
  if (!data) {
    throw new Error('Could not update this profile.');
  }
  return transformDbPersonToAppPerson(data);
};

/** Strip identity from the signed-in people row. Clerk user delete is separate. */
export const anonymizeMyAccount = async (): Promise<{ success: boolean; error?: string }> => {
  const { data, error } = await supabase.rpc('anonymize_my_account');
  if (error) {
    return { success: false, error: error.message };
  }
  const payload = (typeof data === 'string' ? JSON.parse(data) : data) as {
    success?: boolean;
    error?: string;
  } | null;
  if (!payload?.success) {
    return { success: false, error: payload?.error || 'Failed to delete account data' };
  }
  return { success: true };
};

/** Comments on one expense, oldest first. */
export const getExpenseComments = async (transactionId: string): Promise<ExpenseComment[]> => {
  const { data, error } = await supabase
    .from('expense_comments')
    .select('id, transaction_id, author_id, body, created_at')
    .eq('transaction_id', transactionId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    transactionId: row.transaction_id,
    authorId: row.author_id ?? undefined,
    body: row.body,
    createdAt: row.created_at,
  }));
};

/** Leave a comment on an expense. The database fills in the group and the writer. */
export const addExpenseComment = async (transactionId: string, body: string): Promise<void> => {
  const text = body.trim();
  if (!text) throw new Error('Write something first.');
  if (text.length > 1000) throw new Error('Keep it under 1000 characters.');
  const { error } = await supabase.from('expense_comments').insert({ transaction_id: transactionId, body: text });
  if (error) throw error;
};

/** Remove a comment. Allowed for its writer and the group owner. */
export const deleteExpenseComment = async (commentId: string): Promise<void> => {
  const { error } = await supabase.from('expense_comments').delete().eq('id', commentId);
  if (error) throw error;
};
