-- Recurring expenses: an expense that is added again every week, month or year.
-- The template is copied from a real expense when someone turns repeat on.
-- Due copies are posted by post_due_recurring_expenses(), which the app calls
-- when a group is opened. Clients can only read the table; every change goes
-- through the functions below.

CREATE TABLE IF NOT EXISTS public.recurring_expenses (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id           uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  created_by         uuid REFERENCES public.people(id) ON DELETE SET NULL,
  description        text NOT NULL,
  amount             numeric NOT NULL CHECK (amount > 0),
  paid_by_id         uuid NOT NULL,
  payers             jsonb,
  tag                text NOT NULL,
  payment_source_id  uuid REFERENCES public.payment_sources(id) ON DELETE SET NULL,
  split_mode         text NOT NULL,
  split_participants jsonb NOT NULL,
  frequency          text NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
  start_date         date NOT NULL,
  -- How many copies exist so far, the first one included. The next date is
  -- always start_date + posted_count steps, so the 31st stays the 31st (or the
  -- month's last day) instead of drifting.
  posted_count       integer NOT NULL DEFAULT 1 CHECK (posted_count >= 1),
  next_date          date NOT NULL,
  active             boolean NOT NULL DEFAULT true,
  stopped_reason     text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS recurring_expenses_due_idx
  ON public.recurring_expenses (group_id, next_date) WHERE active;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS recurring_id uuid REFERENCES public.recurring_expenses(id) ON DELETE SET NULL;

-- One copy per date per series, however many phones open the group at once.
CREATE UNIQUE INDEX IF NOT EXISTS transactions_recurring_date_uniq
  ON public.transactions (recurring_id, date) WHERE recurring_id IS NOT NULL;

ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Group members can view recurring expenses" ON public.recurring_expenses;
CREATE POLICY "Group members can view recurring expenses" ON public.recurring_expenses
  FOR SELECT USING (
    app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)
  );

REVOKE ALL ON public.recurring_expenses FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.recurring_expenses FROM authenticated;
GRANT SELECT ON public.recurring_expenses TO authenticated;

CREATE OR REPLACE FUNCTION app_private.recurring_step(p_frequency text, p_count integer)
RETURNS interval
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_frequency
    WHEN 'weekly' THEN make_interval(weeks => p_count)
    WHEN 'monthly' THEN make_interval(months => p_count)
    WHEN 'yearly' THEN make_interval(years => p_count)
  END
$$;

-- Turn repeat on for an expense the caller added (or any expense in a group
-- the caller owns). The expense itself becomes the first copy.
CREATE OR REPLACE FUNCTION public.start_recurring_expense(p_transaction_id uuid, p_frequency text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

-- Stop a series. Copies already added stay.
CREATE OR REPLACE FUNCTION public.stop_recurring_expense(p_recurring_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

-- Add every copy that has come due in one group, up to today (India time).
-- Returns how many expenses were added. A series that can no longer be added
-- (for example the payer left the group) is stopped instead of failing.
CREATE OR REPLACE FUNCTION public.post_due_recurring_expenses(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
      -- At most a year of weekly copies in one go, so a long-forgotten series
      -- cannot flood the group.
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
$$;

REVOKE EXECUTE ON FUNCTION app_private.recurring_step(text, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.start_recurring_expense(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stop_recurring_expense(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.post_due_recurring_expenses(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_recurring_expense(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stop_recurring_expense(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_due_recurring_expenses(uuid) TO authenticated;

-- Same body as before, plus: a series that names a placeholder follows the
-- person who claims that seat, like their expenses do.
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
$function$;
