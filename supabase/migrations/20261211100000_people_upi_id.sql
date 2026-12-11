-- UPI settle up: each person can save their own UPI ID so group members can
-- pay them from the Settle Up screen.
-- Readable by anyone who can already see the person (existing SELECT policy);
-- writable only on your own row (existing "Users can update their people").

ALTER TABLE public.people
  ADD COLUMN IF NOT EXISTS upi_id text;

ALTER TABLE public.people
  DROP CONSTRAINT IF EXISTS people_upi_id_format;
ALTER TABLE public.people
  ADD CONSTRAINT people_upi_id_format
  CHECK (upi_id IS NULL OR upi_id ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$');

-- Deleting an account also clears the UPI ID.
CREATE OR REPLACE FUNCTION public.anonymize_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    upi_id = NULL,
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
