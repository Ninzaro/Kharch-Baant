-- Snapshot of the live Gandiva schema (public + app_private), taken 2026-12-14.
-- Schema only, no data. Used by scripts/db-test.sh to build a local test database.
-- Regenerate when the live schema changes outside supabase/migrations.


CREATE TABLE public.people (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  avatar_url text NOT NULL,
  clerk_user_id text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  auth_user_id uuid,
  email text,
  user_id text,
  is_claimed boolean DEFAULT false NOT NULL,
  source text DEFAULT 'manual'::text NOT NULL
);

CREATE TABLE public.groups (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  currency text DEFAULT 'USD'::text NOT NULL,
  group_type text NOT NULL,
  trip_start_date date,
  trip_end_date date,
  created_by uuid NOT NULL,
  is_archived boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  enable_cute_icons boolean DEFAULT true NOT NULL
);

CREATE TABLE public.group_members (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  group_id uuid NOT NULL,
  person_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.payment_sources (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  name text NOT NULL,
  type text NOT NULL,
  details jsonb,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  created_by text,
  user_id text
);

CREATE TABLE public.transactions (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  group_id uuid NOT NULL,
  description text NOT NULL,
  amount numeric(14,4) NOT NULL,
  paid_by_id uuid NOT NULL,
  date date NOT NULL,
  tag text NOT NULL,
  payment_source_id uuid,
  comment text,
  split_mode text NOT NULL,
  split_participants jsonb NOT NULL,
  type text DEFAULT 'expense'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  payers jsonb,
  created_by uuid NOT NULL,
  recurring_id uuid
);

CREATE TABLE public.group_invites (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  group_id uuid NOT NULL,
  invite_token text NOT NULL,
  invited_by uuid NOT NULL,
  expires_at timestamp with time zone DEFAULT (now() + '30 days'::interval) NOT NULL,
  max_uses integer,
  current_uses integer DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  for_person_id uuid
);

CREATE TABLE public.email_invites (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  group_id uuid NOT NULL,
  group_invite_id uuid NOT NULL,
  email text NOT NULL,
  invited_by uuid NOT NULL,
  sent_at timestamp with time zone DEFAULT now(),
  mailersend_message_id text,
  mailersend_status text DEFAULT 'sent'::text,
  status text DEFAULT 'pending'::text,
  accepted_at timestamp with time zone,
  accepted_by uuid,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.group_deletion_requests (
  id uuid DEFAULT uuid_generate_v4() NOT NULL,
  group_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  approved_by uuid,
  approved_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now()
);

CREATE TABLE public.ai_item_cache (
  normalized_name text NOT NULL,
  category text NOT NULL,
  source text DEFAULT 'gemini'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE app_private.request_budget (
  bucket text NOT NULL,
  subject text NOT NULL,
  window_start timestamp with time zone NOT NULL,
  count integer NOT NULL
);

CREATE TABLE public.group_seat_claims (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  group_id uuid NOT NULL,
  seat_person_id uuid NOT NULL,
  claimant_person_id uuid NOT NULL,
  invite_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.transaction_history (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  transaction_id uuid NOT NULL,
  group_id uuid NOT NULL,
  changed_by uuid,
  changed_at timestamp with time zone DEFAULT now() NOT NULL,
  old_values jsonb NOT NULL,
  new_values jsonb NOT NULL
);

CREATE TABLE public.recurring_expenses (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  group_id uuid NOT NULL,
  created_by uuid,
  description text NOT NULL,
  amount numeric NOT NULL,
  paid_by_id uuid NOT NULL,
  payers jsonb,
  tag text NOT NULL,
  payment_source_id uuid,
  split_mode text NOT NULL,
  split_participants jsonb NOT NULL,
  frequency text NOT NULL,
  start_date date NOT NULL,
  posted_count integer DEFAULT 1 NOT NULL,
  next_date date NOT NULL,
  active boolean DEFAULT true NOT NULL,
  stopped_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.expense_comments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  transaction_id uuid NOT NULL,
  group_id uuid NOT NULL,
  author_id uuid,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE transaction_history ADD CONSTRAINT transaction_history_pkey PRIMARY KEY (id);

ALTER TABLE ai_item_cache ADD CONSTRAINT ai_item_cache_pkey PRIMARY KEY (normalized_name);

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_pkey PRIMARY KEY (id);

ALTER TABLE people ADD CONSTRAINT people_pkey PRIMARY KEY (id);

ALTER TABLE groups ADD CONSTRAINT groups_pkey PRIMARY KEY (id);

ALTER TABLE group_members ADD CONSTRAINT group_members_pkey PRIMARY KEY (id);

ALTER TABLE payment_sources ADD CONSTRAINT payment_sources_pkey PRIMARY KEY (id);

ALTER TABLE transactions ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);

ALTER TABLE group_invites ADD CONSTRAINT group_invites_pkey PRIMARY KEY (id);

ALTER TABLE email_invites ADD CONSTRAINT email_invites_pkey PRIMARY KEY (id);

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_pkey PRIMARY KEY (id);

ALTER TABLE group_deletion_requests ADD CONSTRAINT group_deletion_requests_pkey PRIMARY KEY (id);

ALTER TABLE expense_comments ADD CONSTRAINT expense_comments_pkey PRIMARY KEY (id);

ALTER TABLE app_private.request_budget ADD CONSTRAINT request_budget_pkey PRIMARY KEY (bucket, subject, window_start);

ALTER TABLE email_invites ADD CONSTRAINT email_invites_group_invite_id_email_key UNIQUE (group_invite_id, email);

ALTER TABLE people ADD CONSTRAINT people_clerk_user_id_key UNIQUE (clerk_user_id);

ALTER TABLE group_members ADD CONSTRAINT group_members_group_id_person_id_key UNIQUE (group_id, person_id);

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_one_per_claimant UNIQUE (group_id, claimant_person_id);

ALTER TABLE group_invites ADD CONSTRAINT group_invites_invite_token_key UNIQUE (invite_token);

ALTER TABLE ai_item_cache ADD CONSTRAINT ai_item_cache_category_check CHECK ((category = ANY (ARRAY['Food'::text, 'Groceries'::text, 'Transport'::text, 'Travel'::text, 'Housing'::text, 'Utilities'::text, 'Entertainment'::text, 'Shopping'::text, 'Health'::text, 'Other'::text])));

ALTER TABLE ai_item_cache ADD CONSTRAINT ai_item_cache_source_check CHECK ((source = ANY (ARRAY['keyword'::text, 'gemini'::text])));

ALTER TABLE payment_sources ADD CONSTRAINT payment_sources_type_check CHECK ((type = ANY (ARRAY['Credit Card'::text, 'Debit Card'::text, 'UPI'::text, 'Cash'::text, 'Other'::text])));

ALTER TABLE groups ADD CONSTRAINT groups_group_type_check CHECK ((group_type = ANY (ARRAY['trip'::text, 'family_trip'::text, 'flat_sharing'::text, 'expense_management'::text, 'other'::text])));

ALTER TABLE groups ADD CONSTRAINT groups_check CHECK ((((group_type = ANY (ARRAY['trip'::text, 'family_trip'::text])) AND (trip_start_date IS NOT NULL) AND (trip_end_date IS NOT NULL) AND (trip_start_date <= trip_end_date)) OR ((group_type <> ALL (ARRAY['trip'::text, 'family_trip'::text])) AND (trip_start_date IS NULL) AND (trip_end_date IS NULL))));

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_amount_check CHECK ((amount > (0)::numeric));

ALTER TABLE transactions ADD CONSTRAINT transactions_tag_check CHECK ((tag = ANY (ARRAY['Food'::text, 'Groceries'::text, 'Transport'::text, 'Travel'::text, 'Housing'::text, 'Utilities'::text, 'Entertainment'::text, 'Shopping'::text, 'Health'::text, 'Other'::text])));

ALTER TABLE transactions ADD CONSTRAINT transactions_split_mode_check CHECK ((split_mode = ANY (ARRAY['equal'::text, 'unequal'::text, 'percentage'::text, 'shares'::text])));

ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK ((type = ANY (ARRAY['expense'::text, 'settlement'::text, 'adjustment'::text])));

ALTER TABLE group_invites ADD CONSTRAINT group_invites_current_uses_check CHECK ((current_uses >= 0));

ALTER TABLE group_invites ADD CONSTRAINT group_invites_max_uses_check CHECK (((max_uses IS NULL) OR (max_uses > 0)));

ALTER TABLE email_invites ADD CONSTRAINT email_invites_mailersend_status_check CHECK ((mailersend_status = ANY (ARRAY['sent'::text, 'delivered'::text, 'opened'::text, 'clicked'::text, 'bounced'::text, 'failed'::text])));

ALTER TABLE email_invites ADD CONSTRAINT email_invites_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'expired'::text])));

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_frequency_check CHECK ((frequency = ANY (ARRAY['weekly'::text, 'monthly'::text, 'yearly'::text])));

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_posted_count_check CHECK ((posted_count >= 1));

ALTER TABLE group_deletion_requests ADD CONSTRAINT group_deletion_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));

ALTER TABLE expense_comments ADD CONSTRAINT expense_comments_body_check CHECK (((char_length(btrim(body)) >= 1) AND (char_length(btrim(body)) <= 1000)));

ALTER TABLE transactions ADD CONSTRAINT transactions_amount_check CHECK ((amount > (0)::numeric));

ALTER TABLE transactions ADD CONSTRAINT transactions_amount_minor_units_check CHECK ((amount = round(amount, 2)));

ALTER TABLE transaction_history ADD CONSTRAINT transaction_history_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE;

ALTER TABLE transaction_history ADD CONSTRAINT transaction_history_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE transaction_history ADD CONSTRAINT transaction_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE transactions ADD CONSTRAINT transactions_created_by_fkey FOREIGN KEY (created_by) REFERENCES people(id) ON DELETE RESTRICT;

ALTER TABLE group_members ADD CONSTRAINT group_members_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE group_members ADD CONSTRAINT group_members_person_id_fkey FOREIGN KEY (person_id) REFERENCES people(id) ON DELETE CASCADE;

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_seat_person_id_fkey FOREIGN KEY (seat_person_id) REFERENCES people(id) ON DELETE CASCADE;

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_claimant_person_id_fkey FOREIGN KEY (claimant_person_id) REFERENCES people(id) ON DELETE CASCADE;

ALTER TABLE group_seat_claims ADD CONSTRAINT group_seat_claims_invite_id_fkey FOREIGN KEY (invite_id) REFERENCES group_invites(id) ON DELETE SET NULL;

ALTER TABLE transactions ADD CONSTRAINT transactions_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE transactions ADD CONSTRAINT transactions_paid_by_id_fkey FOREIGN KEY (paid_by_id) REFERENCES people(id);

ALTER TABLE transactions ADD CONSTRAINT transactions_payment_source_id_fkey FOREIGN KEY (payment_source_id) REFERENCES payment_sources(id);

ALTER TABLE group_invites ADD CONSTRAINT group_invites_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE group_invites ADD CONSTRAINT group_invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES people(id);

ALTER TABLE email_invites ADD CONSTRAINT email_invites_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE email_invites ADD CONSTRAINT email_invites_group_invite_id_fkey FOREIGN KEY (group_invite_id) REFERENCES group_invites(id) ON DELETE CASCADE;

ALTER TABLE email_invites ADD CONSTRAINT email_invites_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES people(id);

ALTER TABLE email_invites ADD CONSTRAINT email_invites_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES people(id);

ALTER TABLE payment_sources ADD CONSTRAINT payment_sources_created_by_fkey FOREIGN KEY (created_by) REFERENCES people(clerk_user_id);

ALTER TABLE group_deletion_requests ADD CONSTRAINT group_deletion_requests_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE group_deletion_requests ADD CONSTRAINT group_deletion_requests_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES people(id) ON DELETE CASCADE;

ALTER TABLE group_deletion_requests ADD CONSTRAINT group_deletion_requests_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES people(id);

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_created_by_fkey FOREIGN KEY (created_by) REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE recurring_expenses ADD CONSTRAINT recurring_expenses_payment_source_id_fkey FOREIGN KEY (payment_source_id) REFERENCES payment_sources(id) ON DELETE SET NULL;

ALTER TABLE transactions ADD CONSTRAINT transactions_recurring_id_fkey FOREIGN KEY (recurring_id) REFERENCES recurring_expenses(id) ON DELETE SET NULL;

ALTER TABLE expense_comments ADD CONSTRAINT expense_comments_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE;

ALTER TABLE expense_comments ADD CONSTRAINT expense_comments_group_id_fkey FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

ALTER TABLE expense_comments ADD CONSTRAINT expense_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE group_invites ADD CONSTRAINT group_invites_for_person_id_fkey FOREIGN KEY (for_person_id) REFERENCES people(id) ON DELETE SET NULL;

ALTER TABLE groups ADD CONSTRAINT groups_created_by_fkey FOREIGN KEY (created_by) REFERENCES people(id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX people_email_lower_unique ON public.people USING btree (lower(TRIM(BOTH FROM email))) WHERE (email IS NOT NULL);

CREATE INDEX idx_people_clerk_user_id ON public.people USING btree (clerk_user_id);

CREATE INDEX idx_people_auth_user_id ON public.people USING btree (auth_user_id);

CREATE UNIQUE INDEX idx_people_auth_user_id_unique ON public.people USING btree (auth_user_id) WHERE (auth_user_id IS NOT NULL);

CREATE INDEX idx_people_email ON public.people USING btree (email);

CREATE INDEX expense_comments_tx_idx ON public.expense_comments USING btree (transaction_id, created_at);

CREATE INDEX idx_email_invites_email ON public.email_invites USING btree (email);

CREATE INDEX idx_email_invites_group_id ON public.email_invites USING btree (group_id);

CREATE INDEX idx_email_invites_status ON public.email_invites USING btree (status);

CREATE INDEX idx_email_invites_group_invite_id ON public.email_invites USING btree (group_invite_id);

CREATE INDEX idx_group_invites_token ON public.group_invites USING btree (invite_token);

CREATE INDEX idx_group_invites_group_id ON public.group_invites USING btree (group_id);

CREATE INDEX idx_group_invites_expires_at ON public.group_invites USING btree (expires_at);

CREATE INDEX idx_group_invites_active ON public.group_invites USING btree (is_active) WHERE (is_active = true);

CREATE INDEX group_invites_active_seat_idx ON public.group_invites USING btree (for_person_id) WHERE ((for_person_id IS NOT NULL) AND (is_active = true));

CREATE INDEX idx_transactions_group_id ON public.transactions USING btree (group_id);

CREATE INDEX idx_transactions_paid_by_id ON public.transactions USING btree (paid_by_id);

CREATE INDEX idx_transactions_date ON public.transactions USING btree (date);

CREATE INDEX idx_transactions_tag ON public.transactions USING btree (tag);

CREATE UNIQUE INDEX transactions_recurring_date_uniq ON public.transactions USING btree (recurring_id, date) WHERE (recurring_id IS NOT NULL);

CREATE INDEX idx_payment_sources_user_id ON public.payment_sources USING btree (user_id);

CREATE INDEX idx_payment_sources_is_active ON public.payment_sources USING btree (is_active) WHERE (is_active = true);

CREATE INDEX idx_payment_sources_created_by ON public.payment_sources USING btree (created_by);

CREATE UNIQUE INDEX group_deletion_requests_one_pending_per_group ON public.group_deletion_requests USING btree (group_id) WHERE (status = 'pending'::text);

CREATE INDEX idx_group_deletion_requests_group_id ON public.group_deletion_requests USING btree (group_id);

CREATE INDEX idx_group_deletion_requests_status ON public.group_deletion_requests USING btree (status);

CREATE INDEX group_seat_claims_group_idx ON public.group_seat_claims USING btree (group_id);

CREATE INDEX group_seat_claims_seat_idx ON public.group_seat_claims USING btree (seat_person_id);

CREATE INDEX idx_group_members_group_id ON public.group_members USING btree (group_id);

CREATE INDEX idx_group_members_person_id ON public.group_members USING btree (person_id);

CREATE INDEX idx_groups_created_by ON public.groups USING btree (created_by);

CREATE INDEX idx_groups_is_archived ON public.groups USING btree (is_archived);

CREATE INDEX transaction_history_tx_idx ON public.transaction_history USING btree (transaction_id, changed_at DESC);

CREATE INDEX recurring_expenses_due_idx ON public.recurring_expenses USING btree (group_id, next_date) WHERE active;

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.i_created_group(p_group_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM groups g
    JOIN people p ON p.id = g.created_by
    WHERE g.id = p_group_id
      AND p.clerk_user_id IS NOT NULL
      AND p.clerk_user_id = requesting_user_id()
  )
$function$
;

CREATE OR REPLACE FUNCTION app_private.requesting_user_id()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT nullif(
    current_setting('request.jwt.claims', true)::jsonb->>'sub',
    ''
  )
$function$
;

CREATE OR REPLACE FUNCTION public.people_normalize_email()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.email := NULLIF(lower(trim(COALESCE(NEW.email, ''))), '');
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.transactions_money_invariants_tg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.transactions_assert_money_invariants(
    NEW.amount, NEW.split_mode, NEW.split_participants, NEW.payers
  );

  IF NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = NEW.group_id
      AND gm.person_id = NEW.paid_by_id
  ) THEN
    RAISE EXCEPTION 'paid_by_id must be a current group member' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(NEW.split_participants) participant
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = NEW.group_id
        AND gm.person_id = (participant->>'personId')::uuid
    )
  ) THEN
    RAISE EXCEPTION 'split participants must be current group members' USING ERRCODE = '23514';
  END IF;

  IF NEW.payers IS NOT NULL AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(NEW.payers) payer
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.group_members gm
      WHERE gm.group_id = NEW.group_id
        AND gm.person_id = (payer->>'personId')::uuid
    )
  ) THEN
    RAISE EXCEPTION 'payers must be current group members' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.i_am_member_of(p_group_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM group_members gm
    JOIN people p ON gm.person_id = p.id
    WHERE gm.group_id = p_group_id
      AND p.clerk_user_id = requesting_user_id()
  )
$function$
;

CREATE OR REPLACE FUNCTION app_private.i_am_person(p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM people
    WHERE id = p_person_id
      AND clerk_user_id = requesting_user_id()
  )
$function$
;

CREATE OR REPLACE FUNCTION public.set_transaction_author()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_person_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Transaction author cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  SELECT id INTO v_person_id
  FROM people
  WHERE clerk_user_id = requesting_user_id();

  IF v_person_id IS NULL THEN
    RAISE EXCEPTION 'No person record exists for the authenticated user' USING ERRCODE = '42501';
  END IF;

  NEW.created_by := v_person_id;
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.person_is_unclaimed(p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.people p
    WHERE p.id = p_person_id
      AND p.is_claimed = false
      AND p.clerk_user_id IS NULL
      AND p.auth_user_id IS NULL
      AND p.user_id IS NULL
  );
$function$
;

CREATE OR REPLACE FUNCTION app_private.i_own_person(p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM people p
    WHERE p.id = p_person_id
      AND p.clerk_user_id IS NOT NULL
      AND p.clerk_user_id = requesting_user_id()
  )
$function$
;

CREATE OR REPLACE FUNCTION public.requesting_user_id()
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.requesting_user_id() $function$
;

CREATE OR REPLACE FUNCTION public.i_am_member_of(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.i_am_member_of($1) $function$
;

CREATE OR REPLACE FUNCTION public.i_created_group(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.i_created_group($1) $function$
;

CREATE OR REPLACE FUNCTION public.i_can_see_person(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.i_can_see_person($1) $function$
;

CREATE OR REPLACE FUNCTION public.i_am_person(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.i_am_person($1) $function$
;

CREATE OR REPLACE FUNCTION public.i_own_person(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.i_own_person($1) $function$
;

CREATE OR REPLACE FUNCTION public.person_is_unclaimed(uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
AS $function$ SELECT app_private.person_is_unclaimed($1) $function$
;

CREATE OR REPLACE FUNCTION app_private.verified_jwt_email()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN claims IS NULL THEN NULL
    WHEN lower(coalesce(claims->>'email_verified', '')) NOT IN ('true', 't', '1')
      THEN NULL
    ELSE nullif(lower(trim(claims->>'email')), '')
  END
  FROM (
    SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb AS claims
  ) s;
$function$
;

CREATE OR REPLACE FUNCTION public.find_person_by_email(p_email text)
 RETURNS TABLE(id uuid, name text, is_claimed boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.name, p.is_claimed
  FROM public.people AS p
  WHERE requesting_user_id() IS NOT NULL
    AND p.email IS NOT NULL
    AND lower(trim(p.email)) = lower(trim(p_email))
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION public.consume_budget(p_bucket text, p_subject text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT app_private.consume_budget(p_bucket, p_subject, p_max, p_window_seconds);
$function$
;

CREATE OR REPLACE FUNCTION app_private.i_can_see_person(p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'app_private', 'public'
AS $function$
  SELECT
    EXISTS (
      SELECT 1 FROM people p
      WHERE p.id = p_person_id
        AND p.clerk_user_id IS NOT NULL
        AND p.clerk_user_id = requesting_user_id()
    )
    OR EXISTS (
      SELECT 1
      FROM group_members my_gm
      JOIN people me ON me.id = my_gm.person_id
      JOIN group_members their_gm
        ON their_gm.group_id = my_gm.group_id
       AND their_gm.person_id = p_person_id
      WHERE me.clerk_user_id = requesting_user_id()
    )
    OR EXISTS (
      SELECT 1
      FROM group_members gm
      WHERE gm.person_id = p_person_id
        AND i_created_group(gm.group_id)
    );
$function$
;

CREATE OR REPLACE FUNCTION public.settle_up(p_transaction_id uuid, p_group_id uuid, p_payer_id uuid, p_receiver_id uuid, p_amount_minor bigint, p_expected_payer_balance_minor bigint, p_expected_receiver_balance_minor bigint, p_date date, p_description text, p_payment_source_id uuid DEFAULT NULL::uuid, p_comment text DEFAULT NULL::text)
 RETURNS SETOF transactions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_person_id uuid;
  v_existing public.transactions%ROWTYPE;
  v_created public.transactions%ROWTYPE;
  v_payer_balance_minor bigint;
  v_receiver_balance_minor bigint;
  v_split jsonb;
BEGIN
  IF p_payer_id = p_receiver_id THEN
    RAISE EXCEPTION 'Payer and receiver must be different people'
      USING ERRCODE = '23514';
  END IF;

  IF p_amount_minor IS NULL OR p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'Settlement amount must be positive'
      USING ERRCODE = '23514';
  END IF;

  SELECT p.id
  INTO v_caller_person_id
  FROM public.people p
  WHERE p.clerk_user_id = public.requesting_user_id();

  IF v_caller_person_id IS NULL THEN
    RAISE EXCEPTION 'No person record exists for the authenticated user'
      USING ERRCODE = '42501';
  END IF;

  -- Lock the group first. FK checks on new transaction rows take a conflicting
  -- key-share lock, so no expense can be inserted during this balance check.
  PERFORM 1
  FROM public.groups g
  WHERE g.id = p_group_id
    AND (
      g.created_by = v_caller_person_id
      OR EXISTS (
        SELECT 1
        FROM public.group_members gm
        WHERE gm.group_id = g.id
          AND gm.person_id = v_caller_person_id
      )
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caller is not a member of this group'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.person_id = p_payer_id
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = p_group_id
      AND gm.person_id = p_receiver_id
  ) THEN
    RAISE EXCEPTION 'Settlement participants must be current group members'
      USING ERRCODE = '23514';
  END IF;

  IF p_payment_source_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.payment_sources ps
    WHERE ps.id = p_payment_source_id
      AND (
        ps.user_id = public.requesting_user_id()
        OR ps.user_id = v_caller_person_id::text
        OR ps.created_by = public.requesting_user_id()
      )
  ) THEN
    RAISE EXCEPTION 'Payment source is not owned by the caller'
      USING ERRCODE = '42501';
  END IF;

  -- Existing updates/deletes must also wait until the balance snapshot and
  -- settlement insert complete. Keep lock order aligned with delete_group.
  PERFORM 1
  FROM public.transactions t
  WHERE t.group_id = p_group_id
  ORDER BY t.id
  FOR UPDATE;

  v_split := jsonb_build_array(
    jsonb_build_object('personId', p_payer_id::text, 'value', 0),
    jsonb_build_object('personId', p_receiver_id::text, 'value', p_amount_minor::numeric / 100)
  );

  SELECT t.*
  INTO v_existing
  FROM public.transactions t
  WHERE t.id = p_transaction_id;

  IF FOUND THEN
    IF v_existing.created_by <> v_caller_person_id
      OR v_existing.group_id <> p_group_id
      OR v_existing.type <> 'settlement'
      OR v_existing.paid_by_id <> p_payer_id
      OR round(v_existing.amount * 100)::bigint <> p_amount_minor
      OR v_existing.date <> p_date
      OR v_existing.description <> p_description
      OR v_existing.payment_source_id IS DISTINCT FROM p_payment_source_id
      OR v_existing.comment IS DISTINCT FROM p_comment
      OR v_existing.payers IS NOT NULL
      OR v_existing.split_mode <> 'unequal'
      OR v_existing.split_participants <> v_split
    THEN
      RAISE EXCEPTION 'Transaction id is already used for a different write'
        USING ERRCODE = '23505';
    END IF;

    RETURN NEXT v_existing;
    RETURN;
  END IF;

  SELECT
    coalesce(max(b.balance_minor) FILTER (WHERE b.person_id = p_payer_id::text), 0),
    coalesce(max(b.balance_minor) FILTER (WHERE b.person_id = p_receiver_id::text), 0)
  INTO v_payer_balance_minor, v_receiver_balance_minor
  FROM app_private.group_balances_minor(p_group_id) b;

  IF v_payer_balance_minor <> p_expected_payer_balance_minor
    OR v_receiver_balance_minor <> p_expected_receiver_balance_minor
  THEN
    RAISE EXCEPTION 'Balances changed. Reload before recording this settlement.'
      USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.transactions (
    id,
    group_id,
    description,
    amount,
    paid_by_id,
    payers,
    date,
    tag,
    payment_source_id,
    comment,
    type,
    split_mode,
    split_participants
  ) VALUES (
    p_transaction_id,
    p_group_id,
    p_description,
    p_amount_minor::numeric / 100,
    p_payer_id,
    NULL,
    p_date,
    'Other',
    p_payment_source_id,
    p_comment,
    'settlement',
    'unequal',
    v_split
  )
  RETURNING * INTO v_created;

  RETURN NEXT v_created;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.claim_person_by_email(p_email text, p_clerk_id text, p_name text)
 RETURNS SETOF people
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_clerk text := public.requesting_user_id();
  v_arg_email text := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
  v_email text := app_private.verified_jwt_email();
BEGIN
  IF v_clerk IS NULL OR length(trim(v_clerk)) = 0 THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_clerk_id IS NOT NULL
     AND length(trim(p_clerk_id)) > 0
     AND trim(p_clerk_id) IS DISTINCT FROM v_clerk THEN
    RAISE EXCEPTION 'clerk_id mismatch' USING ERRCODE = '42501';
  END IF;

  IF v_email IS NULL
     OR v_arg_email IS NULL
     OR v_arg_email IS DISTINCT FROM v_email THEN
    RAISE EXCEPTION 'Email does not match the verified session' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  UPDATE public.people
  SET
    clerk_user_id = v_clerk,
    user_id = v_clerk,
    name = COALESCE(NULLIF(trim(p_name), ''), name),
    is_claimed = true,
    source = 'self',
    updated_at = now()
  WHERE lower(trim(email)) = v_email
    AND COALESCE(is_claimed, false) = false
    AND clerk_user_id IS NULL
  RETURNING *;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.create_unclaimed_person(p_name text, p_email text DEFAULT NULL::text, p_avatar_url text DEFAULT ''::text)
 RETURNS SETOF people
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF requesting_user_id() IS NULL OR length(trim(requesting_user_id())) = 0 THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Name required' USING ERRCODE = '23514';
  END IF;

  RETURN QUERY
  INSERT INTO people (
    name,
    email,
    avatar_url,
    is_claimed,
    clerk_user_id,
    source
  )
  VALUES (
    trim(p_name),
    NULLIF(lower(trim(COALESCE(p_email, ''))), ''),
    COALESCE(p_avatar_url, ''),
    false,
    NULL,
    'manual'
  )
  RETURNING *;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.anonymize_my_account()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_clerk text := requesting_user_id();
  v_id uuid;
BEGIN
  IF v_clerk IS NULL OR length(trim(v_clerk)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT id INTO v_id
  FROM people
  WHERE clerk_user_id = v_clerk
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('success', true, 'already_gone', true);
  END IF;

  UPDATE people
  SET
    name = 'Deleted user',
    email = NULL,
    avatar_url = '',
    clerk_user_id = NULL,
    auth_user_id = NULL,
    user_id = NULL,
    is_claimed = FALSE,
    source = 'deleted',
    updated_at = now()
  WHERE id = v_id;

  RETURN jsonb_build_object('success', true, 'person_id', v_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.ensure_my_person(p_name text, p_email text DEFAULT NULL::text)
 RETURNS SETOF people
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_clerk text := public.requesting_user_id();
  v_name text := NULLIF(trim(COALESCE(p_name, '')), '');
  v_arg_email text := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
  v_email text := app_private.verified_jwt_email();
  v_placeholder uuid;
BEGIN
  IF v_clerk IS NULL OR length(trim(v_clerk)) = 0 THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF v_arg_email IS NOT NULL AND v_email IS NOT NULL AND v_arg_email IS DISTINCT FROM v_email THEN
    RAISE EXCEPTION 'Email does not match the verified session' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.people WHERE clerk_user_id = v_clerk) THEN
    IF v_email IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.people
      WHERE lower(trim(email)) = v_email
        AND clerk_user_id IS DISTINCT FROM v_clerk
    ) THEN
      v_email := NULL;
    END IF;

    UPDATE public.people
    SET
      name = COALESCE(v_name, name),
      email = COALESCE(v_email, email),
      updated_at = now()
    WHERE clerk_user_id = v_clerk;

    RETURN QUERY
      SELECT * FROM public.people WHERE clerk_user_id = v_clerk LIMIT 1;
    RETURN;
  END IF;

  IF v_email IS NOT NULL THEN
    SELECT id INTO v_placeholder
    FROM public.people
    WHERE lower(trim(email)) = v_email
      AND COALESCE(is_claimed, false) = false
      AND clerk_user_id IS NULL
    FOR UPDATE;

    IF v_placeholder IS NOT NULL THEN
      UPDATE public.people
      SET
        clerk_user_id = v_clerk,
        user_id = v_clerk,
        name = COALESCE(v_name, name),
        is_claimed = true,
        source = 'self',
        updated_at = now()
      WHERE id = v_placeholder;

      RETURN QUERY SELECT * FROM public.people WHERE id = v_placeholder;
      RETURN;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.people WHERE lower(trim(email)) = v_email
    ) THEN
      v_email := NULL;
    END IF;
  END IF;

  RETURN QUERY
  INSERT INTO public.people (
    name, email, avatar_url, clerk_user_id, user_id, is_claimed, source
  )
  VALUES (
    COALESCE(v_name, split_part(COALESCE(v_email, 'user'), '@', 1)),
    v_email,
    '',
    v_clerk,
    v_clerk,
    true,
    'self'
  )
  RETURNING *;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.create_my_group(p_name text, p_currency text, p_group_type text, p_trip_start date DEFAULT NULL::date, p_trip_end date DEFAULT NULL::date, p_enable_cute_icons boolean DEFAULT true)
 RETURNS SETOF groups
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_person_id uuid;
  v_group_id uuid;
BEGIN
  SELECT p.id INTO v_person_id
  FROM people p
  WHERE p.clerk_user_id IS NOT NULL
    AND p.clerk_user_id = requesting_user_id()
  LIMIT 1;

  IF v_person_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  INSERT INTO groups (
    name,
    currency,
    group_type,
    trip_start_date,
    trip_end_date,
    enable_cute_icons,
    created_by
  ) VALUES (
    p_name,
    COALESCE(NULLIF(trim(p_currency), ''), 'INR'),
    p_group_type,
    p_trip_start,
    p_trip_end,
    COALESCE(p_enable_cute_icons, true),
    v_person_id
  )
  RETURNING id INTO v_group_id;

  INSERT INTO group_members (group_id, person_id)
  SELECT v_group_id, v_person_id
  WHERE NOT EXISTS (
    SELECT 1 FROM group_members gm
    WHERE gm.group_id = v_group_id AND gm.person_id = v_person_id
  );

  RETURN QUERY SELECT * FROM groups WHERE id = v_group_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.transactions_assert_money_invariants(p_amount numeric, p_split_mode text, p_split jsonb, p_payers jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  elem jsonb;
  v numeric;
  v_sum numeric := 0;
  p_sum numeric := 0;
BEGIN
  IF p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'amount must use no more than 2 decimal places' USING ERRCODE = '23514';
  END IF;

  IF jsonb_typeof(p_split) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'split_participants must be a JSON array' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(p_split) IS NULL OR jsonb_array_length(p_split) < 1 THEN
    RAISE EXCEPTION 'split_participants must not be empty' USING ERRCODE = '23514';
  END IF;

  FOR elem IN SELECT value FROM jsonb_array_elements(p_split)
  LOOP
    IF coalesce(btrim(elem->>'personId'), '') = '' THEN
      RAISE EXCEPTION 'split_participants[].personId is required' USING ERRCODE = '23514';
    END IF;
    BEGIN
      v := (elem->>'value')::numeric;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'split_participants[].value must be numeric' USING ERRCODE = '23514';
    END;
    IF v < 0 THEN
      RAISE EXCEPTION 'split_participants[].value cannot be negative' USING ERRCODE = '23514';
    END IF;
    IF p_split_mode = 'unequal' AND v <> round(v, 2) THEN
      RAISE EXCEPTION 'unequal split values must use no more than 2 decimal places' USING ERRCODE = '23514';
    END IF;
    v_sum := v_sum + v;
  END LOOP;

  IF p_split_mode = 'unequal' THEN
    IF v_sum <> p_amount THEN
      RAISE EXCEPTION 'unequal split must sum exactly to amount' USING ERRCODE = '23514';
    END IF;
  ELSIF p_split_mode = 'percentage' THEN
    IF v_sum <> 100 THEN
      RAISE EXCEPTION 'percentage split must sum exactly to 100' USING ERRCODE = '23514';
    END IF;
  ELSIF p_split_mode = 'shares' THEN
    IF v_sum <= 0 THEN
      RAISE EXCEPTION 'shares split must have total shares > 0' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_payers IS NULL THEN
    RETURN;
  END IF;
  IF jsonb_typeof(p_payers) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payers must be a JSON array' USING ERRCODE = '23514';
  END IF;
  FOR elem IN SELECT value FROM jsonb_array_elements(p_payers)
  LOOP
    BEGIN
      v := (elem->>'amount')::numeric;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'payers[].amount must be numeric' USING ERRCODE = '23514';
    END;
    IF v < 0 THEN
      RAISE EXCEPTION 'payers[].amount cannot be negative' USING ERRCODE = '23514';
    END IF;
    IF v <> round(v, 2) THEN
      RAISE EXCEPTION 'payers[].amount must use no more than 2 decimal places' USING ERRCODE = '23514';
    END IF;
    p_sum := p_sum + v;
  END LOOP;
  IF p_sum <> p_amount THEN
    RAISE EXCEPTION 'payers must sum exactly to amount' USING ERRCODE = '23514';
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.leave_group(p_group_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_caller_person_id uuid;
  v_creator_person_id uuid;
  v_balance_minor bigint;
  v_deleted_count integer;
BEGIN
  SELECT p.id
  INTO v_caller_person_id
  FROM public.people p
  WHERE p.clerk_user_id = public.requesting_user_id();

  IF v_caller_person_id IS NULL THEN
    RAISE EXCEPTION 'No person record exists for the authenticated user'
      USING ERRCODE = '42501';
  END IF;

  -- Serialize membership departure with settlement creation and group deletion.
  SELECT g.created_by
  INTO v_creator_person_id
  FROM public.groups g
  WHERE g.id = p_group_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_creator_person_id = v_caller_person_id THEN
    RAISE EXCEPTION 'Group creators cannot leave their own group'
      USING ERRCODE = '42501';
  END IF;

  PERFORM 1
  FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.person_id = v_caller_person_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Caller is not a member of this group'
      USING ERRCODE = '42501';
  END IF;

  -- A transaction FK check takes a conflicting lock on the group row. Locking
  -- existing rows as well prevents updates while the balance is evaluated.
  PERFORM 1
  FROM public.transactions t
  WHERE t.group_id = p_group_id
  ORDER BY t.id
  FOR UPDATE;

  WITH transaction_rows AS (
    SELECT
      t.id,
      round(t.amount * 100)::bigint AS amount_minor,
      t.paid_by_id,
      t.payers,
      t.split_mode,
      t.split_participants
    FROM public.transactions t
    WHERE t.group_id = p_group_id
  ), payer_deltas AS (
    SELECT
      payer->>'personId' AS person_id,
      ((payer->>'amount')::numeric * 100)::bigint AS delta_minor
    FROM transaction_rows t
    CROSS JOIN LATERAL jsonb_array_elements(t.payers) payer
    WHERE jsonb_typeof(t.payers) = 'array'
      AND jsonb_array_length(t.payers) > 0

    UNION ALL

    SELECT
      t.paid_by_id::text,
      t.amount_minor
    FROM transaction_rows t
    WHERE t.payers IS NULL
      OR jsonb_typeof(t.payers) <> 'array'
      OR jsonb_array_length(t.payers) = 0
  ), split_raw AS (
    SELECT
      t.id AS transaction_id,
      participant.ordinality,
      participant.value->>'personId' AS person_id,
      t.amount_minor,
      CASE t.split_mode
        WHEN 'equal' THEN
          t.amount_minor::numeric / jsonb_array_length(t.split_participants)
        WHEN 'unequal' THEN
          (participant.value->>'value')::numeric * 100
        WHEN 'percentage' THEN
          t.amount_minor::numeric * (participant.value->>'value')::numeric / 100
        WHEN 'shares' THEN
          t.amount_minor::numeric * (participant.value->>'value')::numeric /
          (
            SELECT sum((share->>'value')::numeric)
            FROM jsonb_array_elements(t.split_participants) share
          )
      END AS raw_share_minor
    FROM transaction_rows t
    CROSS JOIN LATERAL jsonb_array_elements(t.split_participants)
      WITH ORDINALITY AS participant(value, ordinality)
  ), split_base AS (
    SELECT
      transaction_id,
      ordinality,
      person_id,
      amount_minor,
      floor(raw_share_minor)::bigint AS base_share_minor,
      raw_share_minor - floor(raw_share_minor) AS fractional_remainder
    FROM split_raw
  ), split_ranked AS (
    SELECT
      person_id,
      base_share_minor,
      row_number() OVER (
        PARTITION BY transaction_id
        ORDER BY fractional_remainder DESC, ordinality
      ) AS remainder_rank,
      amount_minor - sum(base_share_minor) OVER (
        PARTITION BY transaction_id
      ) AS extra_minor_units
    FROM split_base
  ), deltas AS (
    SELECT person_id, delta_minor
    FROM payer_deltas

    UNION ALL

    SELECT
      person_id,
      -(base_share_minor + CASE
        WHEN remainder_rank <= extra_minor_units THEN 1
        ELSE 0
      END) AS delta_minor
    FROM split_ranked
  )
  SELECT coalesce(sum(delta_minor), 0)::bigint
  INTO v_balance_minor
  FROM deltas
  WHERE person_id = v_caller_person_id::text;

  IF v_balance_minor <> 0 THEN
    RAISE EXCEPTION 'Settle your balance before leaving this group'
      USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.group_members gm
  WHERE gm.group_id = p_group_id
    AND gm.person_id = v_caller_person_id;

  GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
  IF v_deleted_count <> 1 THEN
    RAISE EXCEPTION 'Could not leave this group' USING ERRCODE = 'P0001';
  END IF;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.consume_budget(p_bucket text, p_subject text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_window timestamptz;
  v_count integer;
BEGIN
  IF p_bucket IS NULL OR p_subject IS NULL OR length(p_bucket) = 0 OR length(p_subject) = 0
     OR p_max < 1 OR p_window_seconds < 1 THEN
    RETURN false;
  END IF;

  v_window := to_timestamp(
    floor(extract(epoch FROM clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  INSERT INTO app_private.request_budget (bucket, subject, window_start, count)
  VALUES (left(p_bucket, 64), left(p_subject, 200), v_window, 1)
  ON CONFLICT (bucket, subject, window_start)
  DO UPDATE
    SET count = app_private.request_budget.count + 1
    WHERE app_private.request_budget.count < p_max
  RETURNING count INTO v_count;

  DELETE FROM app_private.request_budget
  WHERE window_start < clock_timestamp() - interval '1 day';

  RETURN v_count IS NOT NULL;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.retarget_person_array(p_items jsonb, p_from text, p_to text, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  elem jsonb;
  pid text;
  val numeric;
  acc jsonb := '{}'::jsonb;
  order_ids text[] := ARRAY[]::text[];
  result jsonb := '[]'::jsonb;
  k text;
BEGIN
  IF p_items IS NULL THEN
    RETURN NULL;
  END IF;

  FOR elem IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    pid := elem->>'personId';
    IF pid = p_from THEN
      pid := p_to;
    END IF;
    IF pid IS NULL OR pid = '' THEN
      CONTINUE;
    END IF;

    IF p_mode = 'payers' THEN
      val := COALESCE((elem->>'amount')::numeric, 0);
    ELSE
      val := COALESCE((elem->>'value')::numeric, 0);
    END IF;

    IF acc ? pid THEN
      IF p_mode IS DISTINCT FROM 'equal' THEN
        acc := jsonb_set(acc, ARRAY[pid], to_jsonb((acc->>pid)::numeric + val));
      END IF;
    ELSE
      acc := acc || jsonb_build_object(pid, val);
      order_ids := array_append(order_ids, pid);
    END IF;
  END LOOP;

  FOREACH k IN ARRAY order_ids
  LOOP
    IF p_mode = 'payers' THEN
      result := result || jsonb_build_array(jsonb_build_object('personId', k, 'amount', (acc->>k)::numeric));
    ELSE
      result := result || jsonb_build_array(jsonb_build_object('personId', k, 'value', (acc->>k)::numeric));
    END IF;
  END LOOP;

  RETURN result;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.claim_placeholder_into(p_from uuid, p_to uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_group uuid;
  v_seat public.people%ROWTYPE;
BEGIN
  IF p_from IS NOT DISTINCT FROM p_to THEN
    RETURN;
  END IF;

  SELECT * INTO v_seat
  FROM public.people
  WHERE id = p_from
  FOR UPDATE;

  IF NOT FOUND
     OR COALESCE(v_seat.is_claimed, false)
     OR v_seat.clerk_user_id IS NOT NULL
     OR v_seat.auth_user_id IS NOT NULL
     OR v_seat.user_id IS NOT NULL THEN
    RAISE EXCEPTION 'This seat was already taken.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('kharch.skip_history', 'on', true);

  FOR v_group IN
    SELECT gm.group_id
    FROM public.group_members gm
    WHERE gm.person_id = p_from
    FOR UPDATE
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.group_members
      WHERE group_id = v_group AND person_id = p_to
    ) THEN
      DELETE FROM public.group_members
      WHERE group_id = v_group AND person_id = p_from;
    ELSE
      UPDATE public.group_members
      SET person_id = p_to
      WHERE group_id = v_group AND person_id = p_from;
    END IF;
  END LOOP;

  UPDATE public.transactions t
  SET
    paid_by_id = CASE WHEN t.paid_by_id = p_from THEN p_to ELSE t.paid_by_id END,
    created_by = CASE WHEN t.created_by = p_from THEN p_to ELSE t.created_by END,
    split_participants = app_private.retarget_person_array(
      t.split_participants,
      p_from::text,
      p_to::text,
      CASE WHEN t.split_mode = 'equal' THEN 'equal' ELSE 'sum' END
    ),
    payers = CASE
      WHEN t.payers IS NULL THEN NULL
      ELSE app_private.retarget_person_array(t.payers, p_from::text, p_to::text, 'payers')
    END
  WHERE t.paid_by_id = p_from
     OR t.created_by = p_from
     OR t.split_participants::text LIKE '%' || p_from::text || '%'
     OR COALESCE(t.payers::text, '') LIKE '%' || p_from::text || '%';

  PERFORM set_config('kharch.skip_history', 'off', true);

  UPDATE public.recurring_expenses r
  SET
    paid_by_id = CASE WHEN r.paid_by_id = p_from THEN p_to ELSE r.paid_by_id END,
    split_participants = app_private.retarget_person_array(
      r.split_participants,
      p_from::text,
      p_to::text,
      CASE WHEN r.split_mode = 'equal' THEN 'equal' ELSE 'sum' END
    ),
    payers = CASE
      WHEN r.payers IS NULL THEN NULL
      ELSE app_private.retarget_person_array(r.payers, p_from::text, p_to::text, 'payers')
    END
  WHERE r.paid_by_id = p_from
     OR r.split_participants::text LIKE '%' || p_from::text || '%'
     OR COALESCE(r.payers::text, '') LIKE '%' || p_from::text || '%';

  UPDATE public.groups SET created_by = p_to WHERE created_by = p_from;
  UPDATE public.group_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.group_invites SET for_person_id = NULL WHERE for_person_id = p_from;
  UPDATE public.email_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.email_invites SET accepted_by = p_to WHERE accepted_by = p_from;

  DELETE FROM public.people WHERE id = p_from;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.group_invites_seat_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD.for_person_id IS NOT NULL
    AND NEW.for_person_id IS NULL
  THEN
    NEW.is_active := false;
    RETURN NEW;
  END IF;

  IF NEW.for_person_id IS NULL THEN
    RETURN NEW;
  END IF;

  NEW.max_uses := 1;

  IF TG_OP = 'UPDATE' AND NEW.for_person_id IS NOT DISTINCT FROM OLD.for_person_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.people p
    WHERE p.id = NEW.for_person_id
      AND COALESCE(p.is_claimed, false) = false
      AND p.clerk_user_id IS NULL
      AND p.auth_user_id IS NULL
      AND p.user_id IS NULL
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = NEW.group_id
      AND gm.person_id = NEW.for_person_id
  ) THEN
    RAISE EXCEPTION 'Invite seat must be an unclaimed member of this group' USING ERRCODE = '23514';
  END IF;

  UPDATE public.group_invites
  SET is_active = false, updated_at = now()
  WHERE for_person_id = NEW.for_person_id
    AND COALESCE(is_active, true) = true
    AND id IS DISTINCT FROM NEW.id;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.is_open_seat(p_group_id uuid, p_person_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    JOIN public.people p ON p.id = gm.person_id
    WHERE gm.group_id = p_group_id
      AND gm.person_id = p_person_id
      AND COALESCE(p.is_claimed, false) = false
      AND p.clerk_user_id IS NULL
      AND p.auth_user_id IS NULL
      AND p.user_id IS NULL
  );
$function$
;

CREATE OR REPLACE FUNCTION public.accept_group_invite(p_token text, p_seat_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_clerk_id text := public.requesting_user_id();
  v_person   public.people%ROWTYPE;
  v_invite   public.group_invites%ROWTYPE;
  v_group    public.groups%ROWTYPE;
  v_existing uuid;
  v_jwt_email text := app_private.verified_jwt_email();
  v_seat boolean := false;
BEGIN
  IF v_clerk_id IS NULL OR length(trim(v_clerk_id)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF p_token IS NULL OR length(trim(p_token)) < 8 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invite');
  END IF;

  SELECT * INTO v_person
  FROM public.people
  WHERE clerk_user_id = v_clerk_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Person record not found');
  END IF;

  SELECT * INTO v_invite
  FROM public.group_invites
  WHERE invite_token = trim(p_token)
    AND COALESCE(is_active, true) = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    UPDATE public.group_invites SET is_active = false, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('success', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.current_uses >= v_invite.max_uses THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.email_invites
    WHERE group_invite_id = v_invite.id AND status = 'pending'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.email_invites ei
    WHERE ei.group_invite_id = v_invite.id
      AND ei.status = 'pending'
      AND lower(trim(ei.email)) IN (
        SELECT lower(trim(candidate))
        FROM (VALUES (v_person.email), (v_jwt_email)) AS emails(candidate)
        WHERE candidate IS NOT NULL AND length(trim(candidate)) > 0
      )
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This invite was sent to a different email');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Group not found');
  END IF;

  -- Open link + "which one is you": record a request for the owner. Nothing moves yet.
  IF p_seat_id IS NOT NULL AND v_invite.for_person_id IS NULL THEN
    IF p_seat_id = v_person.id OR NOT app_private.is_open_seat(v_invite.group_id, p_seat_id) THEN
      RETURN jsonb_build_object('success', false, 'error', 'That member is no longer available to pick');
    END IF;

    INSERT INTO public.group_seat_claims (group_id, seat_person_id, claimant_person_id, invite_id)
    VALUES (v_invite.group_id, p_seat_id, v_person.id, v_invite.id)
    ON CONFLICT (group_id, claimant_person_id) DO UPDATE
      SET seat_person_id = EXCLUDED.seat_person_id,
          invite_id = EXCLUDED.invite_id,
          created_at = now();

    RETURN jsonb_build_object(
      'success', true,
      'pending', true,
      'group_id', v_invite.group_id,
      'group_name', v_group.name
    );
  END IF;

  v_seat := v_invite.for_person_id IS NOT NULL;
  IF v_seat AND v_invite.for_person_id IS DISTINCT FROM v_person.id THEN
    PERFORM app_private.claim_placeholder_into(v_invite.for_person_id, v_person.id);
  END IF;

  SELECT id INTO v_existing
  FROM public.group_members
  WHERE group_id = v_invite.group_id AND person_id = v_person.id
  LIMIT 1;

  IF v_existing IS NOT NULL AND NOT v_seat THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_member', true,
      'group_id', v_invite.group_id,
      'person_id', v_person.id
    );
  END IF;

  IF v_existing IS NULL THEN
    INSERT INTO public.group_members (group_id, person_id)
    VALUES (v_invite.group_id, v_person.id);
  END IF;

  UPDATE public.group_invites
  SET
    current_uses = COALESCE(current_uses, 0) + 1,
    updated_at = now(),
    is_active = CASE
      WHEN max_uses IS NOT NULL AND COALESCE(current_uses, 0) + 1 >= max_uses THEN false
      ELSE is_active
    END
  WHERE id = v_invite.id;

  IF v_person.email IS NOT NULL OR v_jwt_email IS NOT NULL THEN
    UPDATE public.email_invites
    SET
      status = 'accepted',
      accepted_at = now(),
      accepted_by = v_person.id
    WHERE group_invite_id = v_invite.id
      AND status = 'pending'
      AND lower(trim(email)) IN (
        SELECT lower(trim(candidate))
        FROM (VALUES (v_person.email), (v_jwt_email)) AS emails(candidate)
        WHERE candidate IS NOT NULL AND length(trim(candidate)) > 0
      );
  END IF;

  -- Joined some other way: any open request of theirs in this group is moot.
  DELETE FROM public.group_seat_claims
  WHERE group_id = v_invite.group_id AND claimant_person_id = v_person.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_member', v_existing IS NOT NULL AND NOT v_seat,
    'group_id', v_invite.group_id,
    'person_id', v_person.id,
    'group_name', v_group.name
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_invite public.group_invites%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_inviter public.people%ROWTYPE;
  v_seat_name text;
  v_open_seats jsonb := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) < 8 THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  SELECT * INTO v_invite
  FROM public.group_invites
  WHERE invite_token = trim(p_token)
    AND COALESCE(is_active, true) = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    UPDATE public.group_invites SET is_active = false, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.current_uses >= v_invite.max_uses THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  SELECT * INTO v_inviter FROM public.people WHERE id = v_invite.invited_by;

  v_seat_name := NULL;
  IF v_invite.for_person_id IS NOT NULL THEN
    SELECT split_part(p.name, ' ', 1) INTO v_seat_name
    FROM public.people p
    WHERE p.id = v_invite.for_person_id;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', split_part(p.name, ' ', 1)) ORDER BY p.name), '[]'::jsonb)
    INTO v_open_seats
    FROM public.group_members gm
    JOIN public.people p ON p.id = gm.person_id
    WHERE gm.group_id = v_invite.group_id
      AND app_private.is_open_seat(v_invite.group_id, p.id);
  END IF;

  RETURN jsonb_build_object(
    'is_valid', true,
    'invite', jsonb_build_object(
      'expires_at', v_invite.expires_at,
      'max_uses', v_invite.max_uses,
      'current_uses', v_invite.current_uses
    ),
    'group', jsonb_build_object(
      'id', v_group.id,
      'name', v_group.name,
      'currency', v_group.currency,
      'group_type', v_group.group_type
    ),
    'inviter', CASE WHEN v_inviter.id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', v_inviter.name
    ) END,
    'seat_name', v_seat_name,
    'open_seats', v_open_seats
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.my_owned_group_person(p_group_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT p.id
  FROM public.people p
  JOIN public.groups g ON g.created_by = p.id
  WHERE g.id = p_group_id
    AND p.clerk_user_id = public.requesting_user_id()
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION public.reject_group_seat_claim(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_group uuid;
BEGIN
  SELECT group_id INTO v_group FROM public.group_seat_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true);
  END IF;

  IF app_private.my_owned_group_person(v_group) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can decline this');
  END IF;

  DELETE FROM public.group_seat_claims WHERE id = p_claim_id;
  RETURN jsonb_build_object('success', true);
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.fill_expense_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  SELECT t.group_id INTO NEW.group_id
  FROM public.transactions t
  WHERE t.id = NEW.transaction_id;

  IF NEW.group_id IS NULL THEN
    RAISE EXCEPTION 'This expense is no longer available.' USING ERRCODE = '23503';
  END IF;

  SELECT p.id INTO NEW.author_id
  FROM public.people p
  WHERE p.clerk_user_id = app_private.requesting_user_id()
  LIMIT 1;

  IF NEW.author_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to comment.' USING ERRCODE = '42501';
  END IF;

  NEW.body := btrim(NEW.body);
  NEW.created_at := now();
  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.list_group_seat_claims(p_group_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF app_private.my_owned_group_person(p_group_id) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id,
      'seat_person_id', c.seat_person_id,
      'seat_name', seat.name,
      'claimant_person_id', c.claimant_person_id,
      'claimant_name', who.name,
      'claimant_email', who.email,
      'created_at', c.created_at
    ) ORDER BY c.created_at)
    FROM public.group_seat_claims c
    JOIN public.people seat ON seat.id = c.seat_person_id
    JOIN public.people who ON who.id = c.claimant_person_id
    WHERE c.group_id = p_group_id
  ), '[]'::jsonb);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.approve_group_seat_claim(p_claim_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_claim public.group_seat_claims%ROWTYPE;
BEGIN
  SELECT * INTO v_claim
  FROM public.group_seat_claims
  WHERE id = p_claim_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'This request is no longer open');
  END IF;

  IF app_private.my_owned_group_person(v_claim.group_id) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can approve this');
  END IF;

  IF NOT app_private.is_open_seat(v_claim.group_id, v_claim.seat_person_id) THEN
    DELETE FROM public.group_seat_claims WHERE id = v_claim.id;
    RETURN jsonb_build_object('success', false, 'error', 'That member''s spot was already taken');
  END IF;

  -- claim_placeholder_into merges the seat in every group it belongs to, so the
  -- approver must own all of them.
  IF EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.person_id = v_claim.seat_person_id
      AND app_private.my_owned_group_person(gm.group_id) IS NULL
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This member is also in a group you don''t own. Use a Connect link instead.');
  END IF;

  -- Moves membership and expenses, then deletes the placeholder; the cascade
  -- removes this request and any rival requests for the same seat.
  PERFORM app_private.claim_placeholder_into(v_claim.seat_person_id, v_claim.claimant_person_id);

  INSERT INTO public.group_members (group_id, person_id)
  SELECT v_claim.group_id, v_claim.claimant_person_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = v_claim.group_id AND person_id = v_claim.claimant_person_id
  );

  IF v_claim.invite_id IS NOT NULL THEN
    UPDATE public.group_invites
    SET current_uses = COALESCE(current_uses, 0) + 1, updated_at = now()
    WHERE id = v_claim.invite_id;
  END IF;

  DELETE FROM public.group_seat_claims
  WHERE group_id = v_claim.group_id AND claimant_person_id = v_claim.claimant_person_id;

  RETURN jsonb_build_object('success', true, 'group_id', v_claim.group_id);
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.group_balances_minor(p_group_id uuid)
 RETURNS TABLE(person_id text, balance_minor bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH transaction_rows AS (
    SELECT
      t.id,
      round(t.amount * 100)::bigint AS amount_minor,
      t.paid_by_id,
      t.payers,
      t.split_mode,
      t.split_participants
    FROM public.transactions t
    WHERE t.group_id = p_group_id
  ), payer_deltas AS (
    SELECT
      payer->>'personId' AS person_id,
      round((payer->>'amount')::numeric * 100)::bigint AS delta_minor
    FROM transaction_rows t
    CROSS JOIN LATERAL jsonb_array_elements(t.payers) payer
    WHERE jsonb_typeof(t.payers) = 'array'
      AND jsonb_array_length(t.payers) > 0

    UNION ALL

    SELECT
      t.paid_by_id::text,
      t.amount_minor
    FROM transaction_rows t
    WHERE t.payers IS NULL
      OR jsonb_typeof(t.payers) <> 'array'
      OR jsonb_array_length(t.payers) = 0
  ), split_raw AS (
    SELECT
      t.id AS transaction_id,
      participant.ordinality,
      participant.value->>'personId' AS person_id,
      t.amount_minor,
      CASE t.split_mode
        WHEN 'equal' THEN
          t.amount_minor::numeric / jsonb_array_length(t.split_participants)
        WHEN 'unequal' THEN
          (participant.value->>'value')::numeric * 100
        WHEN 'percentage' THEN
          t.amount_minor::numeric * (participant.value->>'value')::numeric / 100
        WHEN 'shares' THEN
          t.amount_minor::numeric * (participant.value->>'value')::numeric /
          (
            SELECT sum((share->>'value')::numeric)
            FROM jsonb_array_elements(t.split_participants) share
          )
      END AS raw_share_minor
    FROM transaction_rows t
    CROSS JOIN LATERAL jsonb_array_elements(t.split_participants)
      WITH ORDINALITY AS participant(value, ordinality)
  ), split_base AS (
    SELECT
      transaction_id,
      ordinality,
      person_id,
      amount_minor,
      floor(raw_share_minor)::bigint AS base_share_minor,
      raw_share_minor - floor(raw_share_minor) AS fractional_remainder
    FROM split_raw
  ), split_ranked AS (
    SELECT
      person_id,
      base_share_minor,
      row_number() OVER (
        PARTITION BY transaction_id
        ORDER BY fractional_remainder DESC, ordinality
      ) AS remainder_rank,
      amount_minor - sum(base_share_minor) OVER (
        PARTITION BY transaction_id
      ) AS extra_minor_units
    FROM split_base
  ), deltas AS (
    SELECT person_id, delta_minor
    FROM payer_deltas

    UNION ALL

    SELECT
      person_id,
      -(base_share_minor + CASE
        WHEN remainder_rank <= extra_minor_units THEN 1
        ELSE 0
      END) AS delta_minor
    FROM split_ranked
  )
  SELECT d.person_id, sum(d.delta_minor)::bigint AS balance_minor
  FROM deltas d
  GROUP BY d.person_id;
$function$
;

CREATE OR REPLACE FUNCTION public.delete_group(p_group_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  -- Lock the group only when the caller is its creator. The lock also prevents
  -- new transactions from referencing this group while deletion is evaluated.
  PERFORM 1
  FROM public.groups g
  JOIN public.people p ON p.id = g.created_by
  WHERE g.id = p_group_id
    AND p.clerk_user_id = public.requesting_user_id()
  FOR UPDATE OF g;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the group creator can delete this group'
      USING ERRCODE = '42501';
  END IF;

  -- Lock existing rows so their balances cannot change between validation and
  -- the cascading DELETE below.
  PERFORM 1
  FROM public.transactions t
  WHERE t.group_id = p_group_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM app_private.group_balances_minor(p_group_id) b
    WHERE b.balance_minor <> 0
  ) THEN
    RAISE EXCEPTION 'All balances must be settled before deleting the group'
      USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.groups WHERE id = p_group_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.log_transaction_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old jsonb := to_jsonb(OLD);
  v_new jsonb := to_jsonb(NEW);
  v_old_changed jsonb := '{}'::jsonb;
  v_new_changed jsonb := '{}'::jsonb;
  v_field text;
  v_changed_by uuid;
BEGIN
  -- Seat claims re-point people ids; that is not an edit anyone made.
  IF current_setting('kharch.skip_history', true) = 'on' THEN
    RETURN NEW;
  END IF;

  FOREACH v_field IN ARRAY ARRAY[
    'description', 'amount', 'paid_by_id', 'payers', 'date', 'tag',
    'payment_source_id', 'comment', 'split_mode', 'split_participants', 'type'
  ] LOOP
    IF (v_old -> v_field) IS DISTINCT FROM (v_new -> v_field) THEN
      v_old_changed := v_old_changed || jsonb_build_object(v_field, v_old -> v_field);
      v_new_changed := v_new_changed || jsonb_build_object(v_field, v_new -> v_field);
    END IF;
  END LOOP;

  IF v_new_changed = '{}'::jsonb THEN
    RETURN NEW;
  END IF;

  SELECT p.id INTO v_changed_by
  FROM public.people p
  WHERE p.clerk_user_id = app_private.requesting_user_id()
  LIMIT 1;

  INSERT INTO public.transaction_history (transaction_id, group_id, changed_by, old_values, new_values)
  VALUES (NEW.id, NEW.group_id, v_changed_by, v_old_changed, v_new_changed);

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION app_private.recurring_step(p_frequency text, p_count integer)
 RETURNS interval
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT CASE p_frequency
    WHEN 'weekly' THEN make_interval(weeks => p_count)
    WHEN 'monthly' THEN make_interval(months => p_count)
    WHEN 'yearly' THEN make_interval(years => p_count)
  END
$function$
;

CREATE OR REPLACE FUNCTION public.start_recurring_expense(p_transaction_id uuid, p_frequency text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_tx public.transactions%ROWTYPE;
  v_me uuid;
  v_id uuid;
BEGIN
  IF p_frequency NOT IN ('weekly', 'monthly', 'yearly') THEN
    RAISE EXCEPTION 'Pick weekly, monthly or yearly.' USING ERRCODE = '22023';
  END IF;

  SELECT p.id INTO v_me
  FROM public.people p
  WHERE p.clerk_user_id = app_private.requesting_user_id()
  LIMIT 1;

  SELECT * INTO v_tx FROM public.transactions WHERE id = p_transaction_id FOR UPDATE;

  IF NOT FOUND OR v_me IS NULL
     OR NOT (v_tx.created_by = v_me OR app_private.i_created_group(v_tx.group_id)) THEN
    RAISE EXCEPTION 'You can only repeat an expense you added.' USING ERRCODE = '42501';
  END IF;

  IF v_tx.type <> 'expense' THEN
    RAISE EXCEPTION 'Only expenses can repeat.' USING ERRCODE = '22023';
  END IF;

  IF v_tx.recurring_id IS NOT NULL THEN
    RAISE EXCEPTION 'This expense already repeats.' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.recurring_expenses (
    group_id, created_by, description, amount, paid_by_id, payers, tag,
    payment_source_id, split_mode, split_participants, frequency,
    start_date, posted_count, next_date
  ) VALUES (
    v_tx.group_id, v_me, v_tx.description, v_tx.amount, v_tx.paid_by_id, v_tx.payers, v_tx.tag,
    v_tx.payment_source_id, v_tx.split_mode, v_tx.split_participants, p_frequency,
    v_tx.date, 1, (v_tx.date + app_private.recurring_step(p_frequency, 1))::date
  )
  RETURNING id INTO v_id;

  UPDATE public.transactions SET recurring_id = v_id WHERE id = v_tx.id;

  RETURN v_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.stop_recurring_expense(p_recurring_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_row public.recurring_expenses%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.recurring_expenses WHERE id = p_recurring_id FOR UPDATE;

  IF NOT FOUND
     OR NOT (app_private.i_created_group(v_row.group_id) OR app_private.i_am_person(v_row.created_by)) THEN
    RAISE EXCEPTION 'Only whoever set it up, or the group owner, can stop it.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.recurring_expenses
  SET active = false, stopped_reason = 'stopped'
  WHERE id = p_recurring_id;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.post_due_recurring_expenses(p_group_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_me uuid;
  v_row public.recurring_expenses%ROWTYPE;
  v_added integer := 0;
  v_batch integer;
  v_inserted integer;
BEGIN
  IF NOT (app_private.i_created_group(p_group_id) OR app_private.i_am_member_of(p_group_id)) THEN
    RAISE EXCEPTION 'Not a member of this group.' USING ERRCODE = '42501';
  END IF;

  SELECT p.id INTO v_me
  FROM public.people p
  WHERE p.clerk_user_id = app_private.requesting_user_id()
  LIMIT 1;

  FOR v_row IN
    SELECT * FROM public.recurring_expenses
    WHERE group_id = p_group_id AND active AND next_date <= v_today
    ORDER BY next_date
    FOR UPDATE SKIP LOCKED
  LOOP
    v_batch := 0;
    BEGIN
      WHILE v_row.next_date <= v_today AND v_batch < 60 LOOP
        INSERT INTO public.transactions (
          group_id, description, amount, paid_by_id, payers, date, tag,
          payment_source_id, split_mode, split_participants, type, created_by, recurring_id
        ) VALUES (
          v_row.group_id, v_row.description, v_row.amount, v_row.paid_by_id, v_row.payers,
          v_row.next_date, v_row.tag, v_row.payment_source_id, v_row.split_mode,
          v_row.split_participants, 'expense', v_me, v_row.id
        )
        ON CONFLICT (recurring_id, date) WHERE recurring_id IS NOT NULL DO NOTHING;
        GET DIAGNOSTICS v_inserted = ROW_COUNT;

        v_added := v_added + v_inserted;
        v_batch := v_batch + 1;
        v_row.posted_count := v_row.posted_count + 1;
        v_row.next_date := (v_row.start_date
          + app_private.recurring_step(v_row.frequency, v_row.posted_count))::date;
      END LOOP;

      UPDATE public.recurring_expenses
      SET posted_count = v_row.posted_count, next_date = v_row.next_date
      WHERE id = v_row.id;
    EXCEPTION WHEN others THEN
      UPDATE public.recurring_expenses
      SET active = false, stopped_reason = 'could_not_add'
      WHERE id = v_row.id;
    END;
  END LOOP;

  RETURN v_added;
END;
$function$
;

CREATE TRIGGER group_invites_seat_check BEFORE INSERT OR UPDATE OF for_person_id, max_uses ON public.group_invites FOR EACH ROW EXECUTE FUNCTION app_private.group_invites_seat_check();

CREATE TRIGGER set_transaction_author_on_write BEFORE INSERT OR UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION set_transaction_author();

CREATE TRIGGER update_people_updated_at BEFORE UPDATE ON public.people FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_groups_updated_at BEFORE UPDATE ON public.groups FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payment_sources_updated_at BEFORE UPDATE ON public.payment_sources FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_transactions_updated_at BEFORE UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_group_invites_updated_at BEFORE UPDATE ON public.group_invites FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER people_normalize_email BEFORE INSERT OR UPDATE OF email ON public.people FOR EACH ROW EXECUTE FUNCTION people_normalize_email();

CREATE TRIGGER transactions_money_invariants_trg BEFORE INSERT OR UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION transactions_money_invariants_tg();

CREATE TRIGGER transactions_log_change AFTER UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION app_private.log_transaction_change();

CREATE TRIGGER expense_comments_fill BEFORE INSERT ON public.expense_comments FOR EACH ROW EXECUTE FUNCTION app_private.fill_expense_comment();

ALTER TABLE app_private.request_budget ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.ai_item_cache ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.expense_comments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.email_invites ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.group_invites ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.payment_sources ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.group_deletion_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.group_seat_claims ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.transaction_history ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can delete their groups" ON public.groups AS PERMISSIVE FOR DELETE TO public USING (app_private.i_created_group(id));

CREATE POLICY "Group members can view transaction history" ON public.transaction_history AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Users can delete group members" ON public.group_members AS PERMISSIVE FOR DELETE TO public USING (app_private.i_created_group(group_id));

CREATE POLICY "Users can view group transactions" ON public.transactions AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Users can view own payment sources" ON public.payment_sources AS PERMISSIVE FOR SELECT TO public USING (((EXISTS ( SELECT 1
   FROM people
  WHERE (((people.id)::text = payment_sources.user_id) AND (people.clerk_user_id = app_private.requesting_user_id())))) OR (user_id = app_private.requesting_user_id())));

CREATE POLICY "Users can insert payment sources" ON public.payment_sources AS PERMISSIVE FOR INSERT TO public WITH CHECK (((EXISTS ( SELECT 1
   FROM people
  WHERE (((people.id)::text = payment_sources.user_id) AND (people.clerk_user_id = app_private.requesting_user_id())))) OR (user_id = app_private.requesting_user_id())));

CREATE POLICY "Users can update own payment sources" ON public.payment_sources AS PERMISSIVE FOR UPDATE TO public USING (((EXISTS ( SELECT 1
   FROM people
  WHERE (((people.id)::text = payment_sources.user_id) AND (people.clerk_user_id = app_private.requesting_user_id())))) OR (user_id = app_private.requesting_user_id())));

CREATE POLICY "Users can insert group transactions" ON public.transactions AS PERMISSIVE FOR INSERT TO public WITH CHECK (((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)) AND app_private.i_am_person(created_by)));

CREATE POLICY "cache_insert" ON public.ai_item_cache AS PERMISSIVE FOR INSERT TO public WITH CHECK ((auth.role() = 'authenticated'::text));

CREATE POLICY "Users can delete own payment sources" ON public.payment_sources AS PERMISSIVE FOR DELETE TO public USING (((EXISTS ( SELECT 1
   FROM people
  WHERE (((people.id)::text = payment_sources.user_id) AND (people.clerk_user_id = app_private.requesting_user_id())))) OR (user_id = app_private.requesting_user_id())));

CREATE POLICY "Users can update own or creator transactions" ON public.transactions AS PERMISSIVE FOR UPDATE TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_person(created_by))) WITH CHECK ((app_private.i_created_group(group_id) OR app_private.i_am_person(created_by)));

CREATE POLICY "Group members can view recurring expenses" ON public.recurring_expenses AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Users can view group members" ON public.group_members AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Users can view related people" ON public.people AS PERMISSIVE FOR SELECT TO authenticated USING (app_private.i_can_see_person(id));

CREATE POLICY "Users can insert people" ON public.people AS PERMISSIVE FOR INSERT TO public WITH CHECK (((clerk_user_id = app_private.requesting_user_id()) OR ((COALESCE(is_claimed, false) = false) AND (clerk_user_id IS NULL))));

CREATE POLICY "Users can update their people" ON public.people AS PERMISSIVE FOR UPDATE TO public USING ((clerk_user_id = app_private.requesting_user_id()));

CREATE POLICY "Users can delete their people" ON public.people AS PERMISSIVE FOR DELETE TO public USING ((clerk_user_id = app_private.requesting_user_id()));

CREATE POLICY "Users can view their groups" ON public.groups AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(id) OR app_private.i_am_member_of(id)));

CREATE POLICY "Users can insert groups" ON public.groups AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (app_private.i_own_person(created_by));

CREATE POLICY "Group members can read comments" ON public.expense_comments AS PERMISSIVE FOR SELECT TO public USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Users can update their groups" ON public.groups AS PERMISSIVE FOR UPDATE TO authenticated USING (app_private.i_created_group(id)) WITH CHECK (app_private.i_am_person(created_by));

CREATE POLICY "Group members can comment" ON public.expense_comments AS PERMISSIVE FOR INSERT TO public WITH CHECK (((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)) AND app_private.i_am_person(author_id)));

CREATE POLICY "Authors and group owners can delete comments" ON public.expense_comments AS PERMISSIVE FOR DELETE TO public USING ((app_private.i_am_person(author_id) OR app_private.i_created_group(group_id)));

CREATE POLICY "Group creators can insert unclaimed members" ON public.group_members AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((app_private.i_created_group(group_id) AND app_private.person_is_unclaimed(person_id)));

CREATE POLICY "Users can delete own or creator transactions" ON public.transactions AS PERMISSIVE FOR DELETE TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_person(created_by)));

CREATE POLICY "Members can view group invites" ON public.group_invites AS PERMISSIVE FOR SELECT TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can create group invites" ON public.group_invites AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can update group invites" ON public.group_invites AS PERMISSIVE FOR UPDATE TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can delete group invites" ON public.group_invites AS PERMISSIVE FOR DELETE TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can view email invites" ON public.email_invites AS PERMISSIVE FOR SELECT TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can insert email invites" ON public.email_invites AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can update email invites" ON public.email_invites AS PERMISSIVE FOR UPDATE TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

CREATE POLICY "Members can delete email invites" ON public.email_invites AS PERMISSIVE FOR DELETE TO authenticated USING ((app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)));

GRANT INSERT ON public.ai_item_cache TO authenticated;

GRANT SELECT ON public.ai_item_cache TO authenticated;

GRANT UPDATE ON public.ai_item_cache TO authenticated;

GRANT DELETE ON public.ai_item_cache TO authenticated;

GRANT TRUNCATE ON public.ai_item_cache TO authenticated;

GRANT REFERENCES ON public.ai_item_cache TO authenticated;

GRANT TRIGGER ON public.ai_item_cache TO authenticated;

GRANT INSERT ON public.ai_item_cache TO service_role;

GRANT SELECT ON public.ai_item_cache TO service_role;

GRANT UPDATE ON public.ai_item_cache TO service_role;

GRANT DELETE ON public.ai_item_cache TO service_role;

GRANT TRUNCATE ON public.ai_item_cache TO service_role;

GRANT REFERENCES ON public.ai_item_cache TO service_role;

GRANT TRIGGER ON public.ai_item_cache TO service_role;

GRANT SELECT ON public.people TO authenticated;

GRANT UPDATE ON public.people TO authenticated;

GRANT DELETE ON public.people TO authenticated;

GRANT TRUNCATE ON public.people TO authenticated;

GRANT REFERENCES ON public.people TO authenticated;

GRANT TRIGGER ON public.people TO authenticated;

GRANT INSERT ON public.people TO service_role;

GRANT SELECT ON public.people TO service_role;

GRANT UPDATE ON public.people TO service_role;

GRANT DELETE ON public.people TO service_role;

GRANT TRUNCATE ON public.people TO service_role;

GRANT REFERENCES ON public.people TO service_role;

GRANT TRIGGER ON public.people TO service_role;

GRANT INSERT ON public.expense_comments TO authenticated;

GRANT SELECT ON public.expense_comments TO authenticated;

GRANT DELETE ON public.expense_comments TO authenticated;

GRANT TRUNCATE ON public.expense_comments TO authenticated;

GRANT REFERENCES ON public.expense_comments TO authenticated;

GRANT TRIGGER ON public.expense_comments TO authenticated;

GRANT INSERT ON public.expense_comments TO service_role;

GRANT SELECT ON public.expense_comments TO service_role;

GRANT UPDATE ON public.expense_comments TO service_role;

GRANT DELETE ON public.expense_comments TO service_role;

GRANT TRUNCATE ON public.expense_comments TO service_role;

GRANT REFERENCES ON public.expense_comments TO service_role;

GRANT TRIGGER ON public.expense_comments TO service_role;

GRANT INSERT ON public.email_invites TO authenticated;

GRANT SELECT ON public.email_invites TO authenticated;

GRANT UPDATE ON public.email_invites TO authenticated;

GRANT DELETE ON public.email_invites TO authenticated;

GRANT TRUNCATE ON public.email_invites TO authenticated;

GRANT REFERENCES ON public.email_invites TO authenticated;

GRANT TRIGGER ON public.email_invites TO authenticated;

GRANT INSERT ON public.email_invites TO service_role;

GRANT SELECT ON public.email_invites TO service_role;

GRANT UPDATE ON public.email_invites TO service_role;

GRANT DELETE ON public.email_invites TO service_role;

GRANT TRUNCATE ON public.email_invites TO service_role;

GRANT REFERENCES ON public.email_invites TO service_role;

GRANT TRIGGER ON public.email_invites TO service_role;

GRANT INSERT ON public.group_invites TO authenticated;

GRANT SELECT ON public.group_invites TO authenticated;

GRANT UPDATE ON public.group_invites TO authenticated;

GRANT DELETE ON public.group_invites TO authenticated;

GRANT TRUNCATE ON public.group_invites TO authenticated;

GRANT REFERENCES ON public.group_invites TO authenticated;

GRANT TRIGGER ON public.group_invites TO authenticated;

GRANT INSERT ON public.group_invites TO service_role;

GRANT SELECT ON public.group_invites TO service_role;

GRANT UPDATE ON public.group_invites TO service_role;

GRANT DELETE ON public.group_invites TO service_role;

GRANT TRUNCATE ON public.group_invites TO service_role;

GRANT REFERENCES ON public.group_invites TO service_role;

GRANT TRIGGER ON public.group_invites TO service_role;

GRANT INSERT ON public.transactions TO authenticated;

GRANT SELECT ON public.transactions TO authenticated;

GRANT UPDATE ON public.transactions TO authenticated;

GRANT DELETE ON public.transactions TO authenticated;

GRANT TRUNCATE ON public.transactions TO authenticated;

GRANT REFERENCES ON public.transactions TO authenticated;

GRANT TRIGGER ON public.transactions TO authenticated;

GRANT INSERT ON public.transactions TO service_role;

GRANT SELECT ON public.transactions TO service_role;

GRANT UPDATE ON public.transactions TO service_role;

GRANT DELETE ON public.transactions TO service_role;

GRANT TRUNCATE ON public.transactions TO service_role;

GRANT REFERENCES ON public.transactions TO service_role;

GRANT TRIGGER ON public.transactions TO service_role;

GRANT INSERT ON public.payment_sources TO authenticated;

GRANT SELECT ON public.payment_sources TO authenticated;

GRANT UPDATE ON public.payment_sources TO authenticated;

GRANT DELETE ON public.payment_sources TO authenticated;

GRANT TRUNCATE ON public.payment_sources TO authenticated;

GRANT REFERENCES ON public.payment_sources TO authenticated;

GRANT TRIGGER ON public.payment_sources TO authenticated;

GRANT INSERT ON public.payment_sources TO service_role;

GRANT SELECT ON public.payment_sources TO service_role;

GRANT UPDATE ON public.payment_sources TO service_role;

GRANT DELETE ON public.payment_sources TO service_role;

GRANT TRUNCATE ON public.payment_sources TO service_role;

GRANT REFERENCES ON public.payment_sources TO service_role;

GRANT TRIGGER ON public.payment_sources TO service_role;

GRANT INSERT ON public.group_deletion_requests TO authenticated;

GRANT SELECT ON public.group_deletion_requests TO authenticated;

GRANT UPDATE ON public.group_deletion_requests TO authenticated;

GRANT DELETE ON public.group_deletion_requests TO authenticated;

GRANT TRUNCATE ON public.group_deletion_requests TO authenticated;

GRANT REFERENCES ON public.group_deletion_requests TO authenticated;

GRANT TRIGGER ON public.group_deletion_requests TO authenticated;

GRANT INSERT ON public.group_deletion_requests TO service_role;

GRANT SELECT ON public.group_deletion_requests TO service_role;

GRANT UPDATE ON public.group_deletion_requests TO service_role;

GRANT DELETE ON public.group_deletion_requests TO service_role;

GRANT TRUNCATE ON public.group_deletion_requests TO service_role;

GRANT REFERENCES ON public.group_deletion_requests TO service_role;

GRANT TRIGGER ON public.group_deletion_requests TO service_role;

GRANT INSERT ON public.group_seat_claims TO service_role;

GRANT SELECT ON public.group_seat_claims TO service_role;

GRANT UPDATE ON public.group_seat_claims TO service_role;

GRANT DELETE ON public.group_seat_claims TO service_role;

GRANT TRUNCATE ON public.group_seat_claims TO service_role;

GRANT REFERENCES ON public.group_seat_claims TO service_role;

GRANT TRIGGER ON public.group_seat_claims TO service_role;

GRANT INSERT ON public.group_members TO authenticated;

GRANT SELECT ON public.group_members TO authenticated;

GRANT UPDATE ON public.group_members TO authenticated;

GRANT DELETE ON public.group_members TO authenticated;

GRANT TRUNCATE ON public.group_members TO authenticated;

GRANT REFERENCES ON public.group_members TO authenticated;

GRANT TRIGGER ON public.group_members TO authenticated;

GRANT INSERT ON public.group_members TO service_role;

GRANT SELECT ON public.group_members TO service_role;

GRANT UPDATE ON public.group_members TO service_role;

GRANT DELETE ON public.group_members TO service_role;

GRANT TRUNCATE ON public.group_members TO service_role;

GRANT REFERENCES ON public.group_members TO service_role;

GRANT TRIGGER ON public.group_members TO service_role;

GRANT INSERT ON public.groups TO authenticated;

GRANT SELECT ON public.groups TO authenticated;

GRANT UPDATE ON public.groups TO authenticated;

GRANT DELETE ON public.groups TO authenticated;

GRANT TRUNCATE ON public.groups TO authenticated;

GRANT REFERENCES ON public.groups TO authenticated;

GRANT TRIGGER ON public.groups TO authenticated;

GRANT INSERT ON public.groups TO service_role;

GRANT SELECT ON public.groups TO service_role;

GRANT UPDATE ON public.groups TO service_role;

GRANT DELETE ON public.groups TO service_role;

GRANT TRUNCATE ON public.groups TO service_role;

GRANT REFERENCES ON public.groups TO service_role;

GRANT TRIGGER ON public.groups TO service_role;

GRANT SELECT ON public.transaction_history TO authenticated;

GRANT TRUNCATE ON public.transaction_history TO authenticated;

GRANT REFERENCES ON public.transaction_history TO authenticated;

GRANT TRIGGER ON public.transaction_history TO authenticated;

GRANT INSERT ON public.transaction_history TO service_role;

GRANT SELECT ON public.transaction_history TO service_role;

GRANT UPDATE ON public.transaction_history TO service_role;

GRANT DELETE ON public.transaction_history TO service_role;

GRANT TRUNCATE ON public.transaction_history TO service_role;

GRANT REFERENCES ON public.transaction_history TO service_role;

GRANT TRIGGER ON public.transaction_history TO service_role;

GRANT SELECT ON public.recurring_expenses TO authenticated;

GRANT TRUNCATE ON public.recurring_expenses TO authenticated;

GRANT REFERENCES ON public.recurring_expenses TO authenticated;

GRANT TRIGGER ON public.recurring_expenses TO authenticated;

GRANT INSERT ON public.recurring_expenses TO service_role;

GRANT SELECT ON public.recurring_expenses TO service_role;

GRANT UPDATE ON public.recurring_expenses TO service_role;

GRANT DELETE ON public.recurring_expenses TO service_role;

GRANT TRUNCATE ON public.recurring_expenses TO service_role;

GRANT REFERENCES ON public.recurring_expenses TO service_role;

GRANT TRIGGER ON public.recurring_expenses TO service_role;

REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO anon;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_updated_at_column() TO service_role;
REVOKE ALL ON FUNCTION app_private.i_created_group(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.i_created_group(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.i_created_group(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.requesting_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.requesting_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.requesting_user_id() TO service_role;
REVOKE ALL ON FUNCTION public.people_normalize_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.people_normalize_email() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.people_normalize_email() TO anon;
GRANT EXECUTE ON FUNCTION public.people_normalize_email() TO authenticated;
GRANT EXECUTE ON FUNCTION public.people_normalize_email() TO service_role;
REVOKE ALL ON FUNCTION public.transactions_money_invariants_tg() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transactions_money_invariants_tg() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.transactions_money_invariants_tg() TO anon;
GRANT EXECUTE ON FUNCTION public.transactions_money_invariants_tg() TO authenticated;
GRANT EXECUTE ON FUNCTION public.transactions_money_invariants_tg() TO service_role;
REVOKE ALL ON FUNCTION app_private.i_am_member_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.i_am_member_of(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.i_am_member_of(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.i_am_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.i_am_person(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.i_am_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.set_transaction_author() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_transaction_author() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_transaction_author() TO service_role;
REVOKE ALL ON FUNCTION app_private.person_is_unclaimed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.person_is_unclaimed(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.person_is_unclaimed(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.i_own_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.i_own_person(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.i_own_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.requesting_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.requesting_user_id() TO service_role;
REVOKE ALL ON FUNCTION public.i_am_member_of(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.i_am_member_of(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.i_created_group(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.i_created_group(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.i_can_see_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.i_can_see_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.i_am_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.i_am_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.i_own_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.i_own_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.person_is_unclaimed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.person_is_unclaimed(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.verified_jwt_email() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.find_person_by_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_person_by_email(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.find_person_by_email(text) TO service_role;
REVOKE ALL ON FUNCTION public.consume_budget(text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_budget(text,text,integer,integer) TO service_role;
REVOKE ALL ON FUNCTION app_private.i_can_see_person(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.i_can_see_person(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.i_can_see_person(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.settle_up(uuid,uuid,uuid,uuid,bigint,bigint,bigint,date,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_up(uuid,uuid,uuid,uuid,bigint,bigint,bigint,date,text,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.settle_up(uuid,uuid,uuid,uuid,bigint,bigint,bigint,date,text,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.claim_person_by_email(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_person_by_email(text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.create_unclaimed_person(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_unclaimed_person(text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_unclaimed_person(text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.anonymize_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.anonymize_my_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.anonymize_my_account() TO service_role;
REVOKE ALL ON FUNCTION public.ensure_my_person(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_my_person(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_my_person(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.create_my_group(text,text,text,date,date,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_my_group(text,text,text,date,date,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_my_group(text,text,text,date,date,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.transactions_assert_money_invariants(numeric,text,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transactions_assert_money_invariants(numeric,text,jsonb,jsonb) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.transactions_assert_money_invariants(numeric,text,jsonb,jsonb) TO anon;
GRANT EXECUTE ON FUNCTION public.transactions_assert_money_invariants(numeric,text,jsonb,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transactions_assert_money_invariants(numeric,text,jsonb,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.leave_group(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leave_group(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_group(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.consume_budget(text,text,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.consume_budget(text,text,integer,integer) TO service_role;
REVOKE ALL ON FUNCTION app_private.retarget_person_array(jsonb,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.claim_placeholder_into(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.group_invites_seat_check() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.is_open_seat(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_group_invite(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_group_invite(text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_group_invite(text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO anon;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO authenticated;
REVOKE ALL ON FUNCTION app_private.my_owned_group_person(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_group_seat_claim(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_group_seat_claim(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_group_seat_claim(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.fill_expense_comment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_group_seat_claims(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_group_seat_claims(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_group_seat_claims(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.approve_group_seat_claim(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_group_seat_claim(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_group_seat_claim(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.group_balances_minor(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_group(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_group(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_group(uuid) TO service_role;
REVOKE ALL ON FUNCTION app_private.log_transaction_change() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.recurring_step(text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.start_recurring_expense(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_recurring_expense(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_recurring_expense(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.stop_recurring_expense(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stop_recurring_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_recurring_expense(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.post_due_recurring_expenses(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.post_due_recurring_expenses(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_due_recurring_expenses(uuid) TO service_role;
