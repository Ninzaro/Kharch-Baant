-- UNDO SCRIPT. Running this reverses the migration of the same name and
-- reopens what it fixed. See docs/rollback-runbook.md before using it.
-- Backup taken 2026-12-16 before migration ledger_checks.
-- Run this to put the money checks back exactly as they were.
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
$function$;

ALTER TABLE public.transactions DROP CONSTRAINT IF EXISTS transactions_amount_finite_check;
ALTER TABLE public.recurring_expenses DROP CONSTRAINT IF EXISTS recurring_expenses_amount_finite_check;
ALTER TABLE public.groups DROP CONSTRAINT IF EXISTS groups_currency_code_check;
