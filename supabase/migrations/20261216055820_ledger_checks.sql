-- Ledger checks: every expense must add up, with real numbers.
--
-- Before this, a member could save an expense through the API that
--   * left out a share value or a payer amount, so the totals were never
--     compared (a missing number made the sum unknown, and an unknown sum
--     never fails a check);
--   * used "NaN" or a text value as a share weight, which broke settle up,
--     leaving and deleting the group for everyone;
--   * used a share weight of 1e21 or more, which crashed the balance screens;
--   * set the group currency to a code like 'ABCD', which crashed the home
--     screen for every member.
-- Existing rows all pass these checks (checked on Gandiva, 16 Dec 2026).

CREATE OR REPLACE FUNCTION public.transactions_assert_money_invariants(
  p_amount numeric, p_split_mode text, p_split jsonb, p_payers jsonb)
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
  -- NaN and Infinity are numeric values in Postgres and pass "> 0".
  IF p_amount IS NULL OR p_amount = 'NaN'::numeric OR p_amount >= 1000000000000 THEN
    RAISE EXCEPTION 'amount must be a number below 1,000,000,000,000' USING ERRCODE = '23514';
  END IF;
  IF p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'amount must use no more than 2 decimal places' USING ERRCODE = '23514';
  END IF;

  IF p_split_mode IS NULL OR p_split_mode NOT IN ('equal', 'unequal', 'percentage', 'shares') THEN
    RAISE EXCEPTION 'unknown split_mode' USING ERRCODE = '23514';
  END IF;

  IF jsonb_typeof(p_split) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'split_participants must be a JSON array' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(p_split) < 1 THEN
    RAISE EXCEPTION 'split_participants must not be empty' USING ERRCODE = '23514';
  END IF;

  FOR elem IN SELECT value FROM jsonb_array_elements(p_split)
  LOOP
    IF jsonb_typeof(elem) IS DISTINCT FROM 'object' OR coalesce(btrim(elem->>'personId'), '') = '' THEN
      RAISE EXCEPTION 'split_participants[].personId is required' USING ERRCODE = '23514';
    END IF;

    -- An equal split doesn't use the value, so it may be left out.
    IF p_split_mode = 'equal' AND coalesce(jsonb_typeof(elem->'value'), 'null') = 'null' THEN
      CONTINUE;
    END IF;
    -- JSON numbers can't be NaN, Infinity or text.
    IF jsonb_typeof(elem->'value') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'split_participants[].value must be a number' USING ERRCODE = '23514';
    END IF;
    v := (elem->>'value')::numeric;

    IF v < 0 THEN
      RAISE EXCEPTION 'split_participants[].value cannot be negative' USING ERRCODE = '23514';
    END IF;
    IF p_split_mode = 'unequal' AND v <> round(v, 2) THEN
      RAISE EXCEPTION 'unequal split values must use no more than 2 decimal places' USING ERRCODE = '23514';
    END IF;
    IF p_split_mode = 'shares' AND v > 1000000 THEN
      RAISE EXCEPTION 'a share weight can be at most 1,000,000' USING ERRCODE = '23514';
    END IF;
    v_sum := v_sum + v;
  END LOOP;

  IF p_split_mode = 'unequal' THEN
    IF v_sum IS DISTINCT FROM p_amount THEN
      RAISE EXCEPTION 'unequal split must sum exactly to amount' USING ERRCODE = '23514';
    END IF;
  ELSIF p_split_mode = 'percentage' THEN
    IF v_sum IS DISTINCT FROM 100::numeric THEN
      RAISE EXCEPTION 'percentage split must sum exactly to 100' USING ERRCODE = '23514';
    END IF;
  ELSIF p_split_mode = 'shares' THEN
    IF NOT (v_sum > 0) THEN
      RAISE EXCEPTION 'shares split must have total shares > 0' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_payers IS NULL OR jsonb_typeof(p_payers) = 'null' THEN
    RETURN;
  END IF;
  IF jsonb_typeof(p_payers) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'payers must be a JSON array' USING ERRCODE = '23514';
  END IF;
  FOR elem IN SELECT value FROM jsonb_array_elements(p_payers)
  LOOP
    IF jsonb_typeof(elem) IS DISTINCT FROM 'object' OR coalesce(btrim(elem->>'personId'), '') = '' THEN
      RAISE EXCEPTION 'payers[].personId is required' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(elem->'amount') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'payers[].amount must be a number' USING ERRCODE = '23514';
    END IF;
    v := (elem->>'amount')::numeric;
    IF v < 0 THEN
      RAISE EXCEPTION 'payers[].amount cannot be negative' USING ERRCODE = '23514';
    END IF;
    IF v <> round(v, 2) THEN
      RAISE EXCEPTION 'payers[].amount must use no more than 2 decimal places' USING ERRCODE = '23514';
    END IF;
    p_sum := p_sum + v;
  END LOOP;
  IF p_sum IS DISTINCT FROM p_amount THEN
    RAISE EXCEPTION 'payers must sum exactly to amount' USING ERRCODE = '23514';
  END IF;
END;
$function$;

-- Amounts are real numbers below a trillion. "NaN" and "Infinity" fail
-- "< 1e12", so they can't be saved by any route.
ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_amount_finite_check CHECK (amount < 1000000000000);
ALTER TABLE public.recurring_expenses
  ADD CONSTRAINT recurring_expenses_amount_finite_check CHECK (amount < 1000000000000);

-- A currency is a three-letter code, such as INR.
ALTER TABLE public.groups
  ADD CONSTRAINT groups_currency_code_check CHECK (currency ~ '^[A-Z]{3}$');
