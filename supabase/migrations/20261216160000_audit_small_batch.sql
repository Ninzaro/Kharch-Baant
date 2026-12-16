-- Security audit, smaller batch (findings 10, 29, 34, 35, 36, TRUNCATE grants).

-- Finding 29: nothing reads ai_item_cache any more, so nobody signed in may write to it.
DROP POLICY IF EXISTS cache_insert ON public.ai_item_cache;
REVOKE ALL ON public.ai_item_cache FROM authenticated, anon;

-- TRUNCATE skips row security, so the app's roles never need it.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE TRUNCATE ON TABLES FROM authenticated, anon;

-- Finding 10: copies of a recurring expense are authored by the series creator,
-- not by whichever member happened to open the group.
CREATE OR REPLACE FUNCTION public.set_transaction_author()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_person_id uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Transaction author cannot be changed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- post_due_recurring_expenses sets this flag (transaction-local) to the series
  -- it is posting. Clients cannot call set_config through the API.
  IF NEW.recurring_id IS NOT NULL
     AND NEW.created_by IS NOT NULL
     AND current_setting('kharch.recurring_post', true) = NEW.recurring_id::text THEN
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
$$;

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
  v_author uuid;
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
    -- Copies belong to whoever set the series up, so only they (or the group
    -- owner) can change them. If they have left the group or deleted their
    -- account, the group owner becomes the author.
    SELECT p.id INTO v_author
    FROM public.people p
    WHERE p.id = v_row.created_by
      AND p.clerk_user_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = v_row.group_id AND gm.person_id = p.id
      );
    IF v_author IS NULL THEN
      SELECT g.created_by INTO v_author FROM public.groups g WHERE g.id = v_row.group_id;
    END IF;
    v_author := COALESCE(v_author, v_me);
    -- Tells set_transaction_author to keep this author for copies of this series only.
    PERFORM set_config('kharch.recurring_post', v_row.id::text, true);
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
          v_row.split_participants, 'expense', v_author, v_row.id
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

  PERFORM set_config('kharch.recurring_post', '', true);
  RETURN v_added;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.post_due_recurring_expenses(uuid) FROM PUBLIC, anon;

-- Finding 36: an expense can only use a payment source that belongs to its author.
CREATE OR REPLACE FUNCTION public.transactions_money_invariants_tg()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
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

  IF NEW.payment_source_id IS NOT NULL
     AND NOT (TG_OP = 'UPDATE' AND NEW.payment_source_id IS NOT DISTINCT FROM OLD.payment_source_id)
     AND NOT (NEW.recurring_id IS NOT NULL
              AND current_setting('kharch.recurring_post', true) = NEW.recurring_id::text)
     AND NOT EXISTS (
       SELECT 1
       FROM public.payment_sources ps
       JOIN public.people p ON p.id = NEW.created_by
       WHERE ps.id = NEW.payment_source_id
         AND (ps.user_id = p.clerk_user_id
              OR ps.user_id = p.id::text
              OR ps.created_by = p.clerk_user_id)
     ) THEN
    RAISE EXCEPTION 'Payment source is not owned by the expense author' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- Finding 35: placeholders get a name of sensible length, no stored picture,
-- and each account can add a limited number per hour.
CREATE OR REPLACE FUNCTION public.create_unclaimed_person(p_name text, p_email text DEFAULT NULL::text, p_avatar_url text DEFAULT ''::text)
RETURNS SETOF people
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF requesting_user_id() IS NULL OR length(trim(requesting_user_id())) = 0 THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Name required' USING ERRCODE = '23514';
  END IF;

  IF length(trim(p_name)) > 80 THEN
    RAISE EXCEPTION 'Name is too long' USING ERRCODE = '23514';
  END IF;

  IF NOT app_private.consume_budget('create_unclaimed_person', requesting_user_id(), 50, 3600) THEN
    RAISE EXCEPTION 'Too many people added. Try again in a little while.' USING ERRCODE = '53400';
  END IF;

  -- p_email and p_avatar_url are accepted so installed apps keep working, and ignored.
  RETURN QUERY
  INSERT INTO people (name, email, avatar_url, is_claimed, clerk_user_id, source)
  VALUES (trim(p_name), NULL, '', false, NULL, 'manual')
  RETURNING *;
END;
$$;

-- Finding 34: deleting an account also removes the address from email invites,
-- and clears payment sources so their sign-in link can't block the deletion.
CREATE OR REPLACE FUNCTION public.anonymize_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clerk text := requesting_user_id();
  v_id uuid;
  v_email text;
BEGIN
  IF v_clerk IS NULL OR length(trim(v_clerk)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  SELECT id, email INTO v_id, v_email
  FROM people
  WHERE clerk_user_id = v_clerk
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('success', true, 'already_gone', true);
  END IF;

  -- Payment sources stay (old expenses point at them) but lose their details,
  -- and stop pointing at the sign-in id that is about to be cleared.
  UPDATE payment_sources
  SET created_by = NULL, user_id = v_id::text, details = NULL, is_active = false, updated_at = now()
  WHERE created_by = v_clerk OR user_id = v_clerk OR user_id = v_id::text;

  UPDATE email_invites SET email = '' WHERE accepted_by = v_id;
  IF v_email IS NOT NULL AND length(trim(v_email)) > 0 THEN
    DELETE FROM email_invites
    WHERE status <> 'accepted' AND lower(email) = lower(trim(v_email));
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
$$;

REVOKE EXECUTE ON FUNCTION public.anonymize_my_account() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_unclaimed_person(text, text, text) FROM PUBLIC, anon;

-- Accounts deleted before this change: clear their address from accepted invites.
UPDATE public.email_invites ei SET email = ''
FROM public.people p
WHERE p.id = ei.accepted_by AND p.source = 'deleted' AND ei.email <> '';
