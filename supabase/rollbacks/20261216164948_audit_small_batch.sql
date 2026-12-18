-- UNDO SCRIPT. Running this reverses the migration of the same name and
-- reopens what it fixed. See docs/rollback-runbook.md before using it.
-- Revert for 20261216..._audit_small_batch (restores state before the migration).
BEGIN;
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

  -- p_email is accepted so installed apps keep working, and ignored.
  RETURN QUERY
  INSERT INTO people (name, email, avatar_url, is_claimed, clerk_user_id, source)
  VALUES (trim(p_name), NULL, COALESCE(p_avatar_url, ''), false, NULL, 'manual')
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
CREATE POLICY cache_insert ON public.ai_item_cache FOR INSERT WITH CHECK (auth.role() = 'authenticated');
GRANT INSERT ON public.ai_item_cache TO authenticated;
GRANT TRUNCATE ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT TRUNCATE ON TABLES TO authenticated;
-- Accepted email_invites rows whose address was cleared are not restored.
COMMIT;
