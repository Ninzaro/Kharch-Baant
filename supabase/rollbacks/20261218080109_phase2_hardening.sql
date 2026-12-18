-- UNDO SCRIPT for supabase/migrations/20261218080109_phase2_hardening.sql.
-- Run by hand only if that change has to be taken back. Not applied by CI.

ALTER FUNCTION public.update_updated_at_column() RESET search_path;
ALTER FUNCTION public.people_normalize_email() RESET search_path;
ALTER FUNCTION public.requesting_user_id() RESET search_path;
ALTER FUNCTION public.i_am_member_of(uuid) RESET search_path;
ALTER FUNCTION public.i_created_group(uuid) RESET search_path;
ALTER FUNCTION public.i_can_see_person(uuid) RESET search_path;
ALTER FUNCTION public.i_am_person(uuid) RESET search_path;
ALTER FUNCTION public.i_own_person(uuid) RESET search_path;
ALTER FUNCTION public.person_is_unclaimed(uuid) RESET search_path;

REVOKE UPDATE (name, avatar_url, email) ON public.people FROM authenticated;
GRANT UPDATE ON public.people TO authenticated;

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
$function$;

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
    AND p.source IS DISTINCT FROM 'deleted'
    AND app_private.i_can_see_person(p.id)
  ORDER BY p.is_claimed DESC
  LIMIT 1;
$function$;
