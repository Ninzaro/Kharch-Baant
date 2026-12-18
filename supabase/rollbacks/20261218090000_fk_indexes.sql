-- Undo for supabase/migrations/20261218090000_fk_indexes.sql
-- Dropping these indexes changes no data.

DROP INDEX IF EXISTS public.idx_transactions_created_by;
DROP INDEX IF EXISTS public.idx_transactions_payment_source_id;
DROP INDEX IF EXISTS public.idx_group_invites_invited_by;
DROP INDEX IF EXISTS public.idx_email_invites_accepted_by;
DROP INDEX IF EXISTS public.idx_email_invites_invited_by;
DROP INDEX IF EXISTS public.idx_group_deletion_requests_approved_by;
DROP INDEX IF EXISTS public.idx_group_deletion_requests_requested_by;
DROP INDEX IF EXISTS public.idx_group_seat_claims_claimant_person_id;
DROP INDEX IF EXISTS public.idx_group_seat_claims_invite_id;
DROP INDEX IF EXISTS public.idx_transaction_history_changed_by;
DROP INDEX IF EXISTS public.idx_transaction_history_group_id;
DROP INDEX IF EXISTS public.idx_recurring_expenses_created_by;
DROP INDEX IF EXISTS public.idx_recurring_expenses_payment_source_id;
DROP INDEX IF EXISTS public.idx_expense_comments_author_id;
DROP INDEX IF EXISTS public.idx_expense_comments_group_id;
DROP INDEX IF EXISTS public.idx_group_removals_person_id;
