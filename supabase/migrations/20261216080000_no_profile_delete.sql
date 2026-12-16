-- Audit item 4: a member could delete their own profile (people row) to escape a debt.
-- Deleting the row cascaded into group_members and erased them from every group,
-- even with money still owed. Account removal already goes through
-- anonymize_my_account(), which keeps the row and its balances.

-- 1. Members can no longer delete or truncate profiles directly.
DROP POLICY IF EXISTS "Users can delete their people" ON public.people;
REVOKE DELETE, TRUNCATE ON public.people FROM authenticated, anon;

-- TRUNCATE skips row security and row triggers, so no member may use it on memberships.
REVOKE TRUNCATE ON public.group_members FROM authenticated, anon;

-- 2. Second layer: a membership with money still owed can't be removed directly.
-- Owners remove members with a plain DELETE from the app. That now refuses a member
-- whose balance isn't zero, as leave_group() already does for members leaving.
-- Trusted paths (SECURITY DEFINER functions, cascades from deleting a group,
-- service_role) run as another role and are left alone.

-- Says whether a member still owes or is owed money in a group.
-- Answers only for groups the caller created or belongs to.
CREATE OR REPLACE FUNCTION app_private.member_has_balance(p_group_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT (app_private.i_created_group(p_group_id) OR app_private.i_am_member_of(p_group_id))
    AND EXISTS (
      SELECT 1
      FROM app_private.group_balances_minor(p_group_id) b
      WHERE b.person_id = p_person_id::text
        AND b.balance_minor <> 0
    );
$function$;

REVOKE ALL ON FUNCTION app_private.member_has_balance(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.member_has_balance(uuid, uuid) TO authenticated, service_role;

-- Runs as the caller (not SECURITY DEFINER), so current_user tells a direct
-- delete by a member apart from a delete inside a trusted function.
CREATE OR REPLACE FUNCTION app_private.block_unsettled_member_removal()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN OLD;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.groups g WHERE g.id = OLD.group_id) THEN
    RETURN OLD;
  END IF;

  IF app_private.member_has_balance(OLD.group_id, OLD.person_id) THEN
    RAISE EXCEPTION 'Settle this member''s balance before removing them.'
      USING ERRCODE = '23514';
  END IF;

  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION app_private.block_unsettled_member_removal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.block_unsettled_member_removal() TO authenticated, service_role;

DROP TRIGGER IF EXISTS group_members_block_unsettled_removal ON public.group_members;
CREATE TRIGGER group_members_block_unsettled_removal
  BEFORE DELETE ON public.group_members
  FOR EACH ROW
  EXECUTE FUNCTION app_private.block_unsettled_member_removal();
