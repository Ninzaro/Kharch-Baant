// SUPABASE-ONLY SERVICE EXPORTS
// This file now acts as a thin facade over the Supabase implementation to keep existing imports stable.
// All mock/in-memory logic has been removed as we are migrating fully to persistent storage.

import { Group, Transaction, PaymentSource, Person } from '../types';
import { supabase } from '../lib/supabase';
import * as supabaseApi from './supabaseApiService';
import * as env from '../utils/env';

// GROUPS
export const getGroups = async (personId?: string): Promise<Group[]> => supabaseApi.getGroups(personId);
export const addGroup = async (groupData: Omit<Group, 'id'>, personId?: string): Promise<Group> => supabaseApi.addGroup(groupData, personId);
export const updateGroup = async (
  groupId: string,
  groupData: Omit<Group, 'id'>,
  loadedMembers?: string[],
): Promise<Group> => supabaseApi.updateGroup(groupId, groupData, loadedMembers);
export const leaveGroup = async (groupId: string): Promise<{ success: boolean }> => supabaseApi.leaveGroup(groupId);
export const batchApplyEmojisToGroupTransactions = async (groupId: string): Promise<void> => supabaseApi.batchApplyEmojisToGroupTransactions(groupId);
export const subscribeToGroups = (personId: string, callback: (payload: any) => void) => supabaseApi.subscribeToGroups(personId, callback);
export const subscribeToTransactions = (personId: string, callback: (payload: any) => void) => supabaseApi.subscribeToTransactions(personId, callback);
export const subscribeToPaymentSources = (personId: string, callback: (payload: any) => void) => supabaseApi.subscribeToPaymentSources(personId, callback);
export const subscribeToPeople = (personId: string, callback: (payload: any) => void) => supabaseApi.subscribeToPeople(personId, callback);
export const subscribeToGroupMembers = (personId: string, callback: (payload: any) => void) => supabaseApi.subscribeToGroupMembers(personId, callback);

// TRANSACTIONS
export const getTransactions = async (personId?: string): Promise<Transaction[]> => supabaseApi.getTransactions(personId);
export const addTransaction = async (
  groupId: string,
  transactionData: Omit<Transaction, 'id' | 'groupId'>,
  transactionId?: string,
): Promise<Transaction> => supabaseApi.addTransaction(groupId, transactionData, transactionId);
export const settleUp = async (
  groupId: string,
  transactionData: Omit<Transaction, 'id' | 'groupId'>,
  context: supabaseApi.SettlementWriteContext,
): Promise<Transaction> => supabaseApi.settleUp(groupId, transactionData, context);
export const updateTransaction = async (transactionId: string, transactionData: Partial<Omit<Transaction, 'id' | 'groupId'>>): Promise<Transaction> => supabaseApi.updateTransaction(transactionId, transactionData);
export const deleteTransaction = async (transactionId: string): Promise<{ success: boolean }> => supabaseApi.deleteTransaction(transactionId);

// PAYMENT SOURCES
export const getPaymentSources = async (personId?: string): Promise<PaymentSource[]> => supabaseApi.getPaymentSources(personId);
export const addPaymentSource = async (sourceData: Omit<PaymentSource, 'id'>, personId?: string): Promise<PaymentSource> => supabaseApi.addPaymentSource(sourceData, personId);
export const deletePaymentSource = async (paymentSourceId: string): Promise<{ success: boolean }> => supabaseApi.deletePaymentSource(paymentSourceId);
export const archivePaymentSource = async (paymentSourceId: string): Promise<{ success: boolean }> => supabaseApi.archivePaymentSource(paymentSourceId);

// PEOPLE
export const getPeople = async (personId?: string): Promise<Person[]> => supabaseApi.getPeople(personId);
export const addPerson = async (personData: Omit<Person, 'id'>): Promise<Person> => supabaseApi.addPerson(personData);
export { findPersonByEmail, updatePerson } from './supabaseApiService';

// USER MANAGEMENT
export const ensureUserExists = async (userId: string, userName: string, userEmail: string): Promise<Person> => supabaseApi.ensureUserExists(userId, userName, userEmail);
export const anonymizeMyAccount = (): Promise<{ success: boolean; error?: string }> =>
  supabaseApi.anonymizeMyAccount();

// TRANSACTION HISTORY
export {
    getTransactionHistory,
    startRecurringExpense,
    stopRecurringExpense,
    postDueRecurringExpenses,
    getRecurringExpenses,
    getExpenseComments,
    addExpenseComment,
    deleteExpenseComment,
} from './supabaseApiService';

// SEAT CLAIMS (owner approves a joiner taking over a name-only member)
export {
  listGroupSeatClaims,
  approveGroupSeatClaim,
  rejectGroupSeatClaim,
  getMyJoinRequests,
  dismissJoinRequest,
  resetGroupLinks,
  setGroupJoinApproval,
} from './supabaseApiService';

// MEMBERSHIP HELPERS
/**
 * Emails a one-use link for a typed name, so the person behind the email takes
 * that name over when they open it, signed up or not. Only the group owner can
 * make name links; the email address stays on the invite, never on the person.
 */
export const emailNameLink = async (
  groupId: string,
  invitedBy: string,
  personId: string,
  email: string,
): Promise<void> => {
  await supabaseApi.createGroupInvite({
    groupId,
    invitedBy,
    emails: [email.trim().toLowerCase()],
    forPersonId: personId,
    maxUses: 1,
    expiresInDays: 7,
  });
};

/** Claimed accounts are not inserted. They get a one-use email invite and join on accept. */
export const inviteClaimedMember = async (
  groupId: string,
  invitedBy: string,
  email: string,
): Promise<void> => {
  await supabaseApi.createGroupInvite({
    groupId,
    invitedBy,
    emails: [email.trim().toLowerCase()],
    maxUses: 1,
    expiresInDays: 7,
  });
};

export const addPersonToGroup = async (
  groupId: string,
  data: { name: string; email?: string; avatarUrl?: string }
): Promise<Person> => {
  // If email provided, check for existing person to avoid duplicates
  if (data.email) {
    const existing = await supabaseApi.findPersonByEmail(data.email);
    if (existing) {
      if (existing.isClaimed) {
        throw new Error('This user must join through an invite link.');
      }
      // Reuse existing person — just link to group (ignore if already a member)
      const { error } = await supabase
        .from('group_members')
        .insert({ group_id: groupId, person_id: existing.id });
      if (error && error.code !== '23505') throw error;
      return existing;
    }
  }

  // Create new person then link (empty avatar → local initials in Avatar component)
  const person = await supabaseApi.addPerson({
    name: data.name,
    email: data.email,
    avatarUrl: data.avatarUrl ?? '',
    source: 'manual',
  });

  const { error } = await supabase
    .from('group_members')
    .insert({ group_id: groupId, person_id: person.id });
  if (error) throw error;
  return person;
};

// Warning helper: can be invoked at app bootstrap to ensure envs are present.
export const assertSupabaseEnvironment = () => {
  const missing: string[] = [];
  if (!env.getEnvValue('VITE_SUPABASE_URL', 'REACT_APP_SUPABASE_URL')) missing.push('VITE_SUPABASE_URL');
  if (!env.getEnvValue('VITE_SUPABASE_ANON_KEY', 'REACT_APP_SUPABASE_ANON_KEY')) missing.push('VITE_SUPABASE_ANON_KEY');
  if (missing.length) {
    console.warn('[Supabase] Missing environment variables:', missing.join(', '));
  }
};
