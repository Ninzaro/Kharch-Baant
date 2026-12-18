-- Phase 3, item 17: indexes for the 16 foreign keys that Supabase's
-- performance advisor lists as unindexed. Unused indexes are left alone until
-- there is real traffic to judge them by.
-- Undo: supabase/rollbacks/20261218090000_fk_indexes.sql

CREATE INDEX IF NOT EXISTS idx_transactions_created_by ON public.transactions (created_by);
CREATE INDEX IF NOT EXISTS idx_transactions_payment_source_id ON public.transactions (payment_source_id);
CREATE INDEX IF NOT EXISTS idx_group_invites_invited_by ON public.group_invites (invited_by);
CREATE INDEX IF NOT EXISTS idx_email_invites_accepted_by ON public.email_invites (accepted_by);
CREATE INDEX IF NOT EXISTS idx_email_invites_invited_by ON public.email_invites (invited_by);
CREATE INDEX IF NOT EXISTS idx_group_deletion_requests_approved_by ON public.group_deletion_requests (approved_by);
CREATE INDEX IF NOT EXISTS idx_group_deletion_requests_requested_by ON public.group_deletion_requests (requested_by);
CREATE INDEX IF NOT EXISTS idx_group_seat_claims_claimant_person_id ON public.group_seat_claims (claimant_person_id);
CREATE INDEX IF NOT EXISTS idx_group_seat_claims_invite_id ON public.group_seat_claims (invite_id);
CREATE INDEX IF NOT EXISTS idx_transaction_history_changed_by ON public.transaction_history (changed_by);
CREATE INDEX IF NOT EXISTS idx_transaction_history_group_id ON public.transaction_history (group_id);
CREATE INDEX IF NOT EXISTS idx_recurring_expenses_created_by ON public.recurring_expenses (created_by);
CREATE INDEX IF NOT EXISTS idx_recurring_expenses_payment_source_id ON public.recurring_expenses (payment_source_id);
CREATE INDEX IF NOT EXISTS idx_expense_comments_author_id ON public.expense_comments (author_id);
CREATE INDEX IF NOT EXISTS idx_expense_comments_group_id ON public.expense_comments (group_id);
CREATE INDEX IF NOT EXISTS idx_group_removals_person_id ON public.group_removals (person_id);
