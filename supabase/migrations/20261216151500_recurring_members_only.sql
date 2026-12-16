-- Audit item 5: someone who left a group could still start or stop its recurring expenses.
-- start_recurring_expense and stop_recurring_expense are SECURITY DEFINER and checked only
-- who added the expense, not whether the caller is still in the group. Both now also need
-- the caller to be the group's owner or a current member, as post_due_recurring_expenses does.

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
     OR NOT (app_private.i_created_group(v_tx.group_id) OR app_private.i_am_member_of(v_tx.group_id))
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
$function$;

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
     OR NOT (
       app_private.i_created_group(v_row.group_id)
       OR (app_private.i_am_person(v_row.created_by) AND app_private.i_am_member_of(v_row.group_id))
     ) THEN
    RAISE EXCEPTION 'Only whoever set it up, or the group owner, can stop it.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.recurring_expenses
  SET active = false, stopped_reason = 'stopped'
  WHERE id = p_recurring_id;
END;
$function$;
