-- Edit history: every change to a transaction is logged with who made it,
-- when, and the old and new value of each field that changed.
-- Written only by the trigger below; readable by people in the group.

CREATE TABLE IF NOT EXISTS public.transaction_history (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  group_id       uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  changed_by     uuid REFERENCES public.people(id) ON DELETE SET NULL,
  changed_at     timestamptz NOT NULL DEFAULT now(),
  old_values     jsonb NOT NULL,
  new_values     jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS transaction_history_tx_idx
  ON public.transaction_history (transaction_id, changed_at DESC);

ALTER TABLE public.transaction_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Group members can view transaction history" ON public.transaction_history;
CREATE POLICY "Group members can view transaction history" ON public.transaction_history
  FOR SELECT USING (
    app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)
  );

-- No INSERT/UPDATE/DELETE policies: clients can only read.
REVOKE ALL ON public.transaction_history FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.transaction_history FROM authenticated;
GRANT SELECT ON public.transaction_history TO authenticated;

CREATE OR REPLACE FUNCTION app_private.log_transaction_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE EXECUTE ON FUNCTION app_private.log_transaction_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS transactions_log_change ON public.transactions;
CREATE TRIGGER transactions_log_change
  AFTER UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION app_private.log_transaction_change();

-- Same body as before, plus the skip flag so claiming a seat is not logged as edits.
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

  UPDATE public.groups SET created_by = p_to WHERE created_by = p_from;
  UPDATE public.group_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.group_invites SET for_person_id = NULL WHERE for_person_id = p_from;
  UPDATE public.email_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.email_invites SET accepted_by = p_to WHERE accepted_by = p_from;

  DELETE FROM public.people WHERE id = p_from;
END;
$function$;
