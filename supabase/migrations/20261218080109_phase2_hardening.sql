-- Launch checklist, Phase 2 (items 10 and 13): database hardening.

-- Item 13a: fix the search path of nine older helper functions, so they can't be
-- pointed at look-alike objects in another schema.
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.people_normalize_email() SET search_path = public;
ALTER FUNCTION public.requesting_user_id() SET search_path = public;
ALTER FUNCTION public.i_am_member_of(uuid) SET search_path = public;
ALTER FUNCTION public.i_created_group(uuid) SET search_path = public;
ALTER FUNCTION public.i_can_see_person(uuid) SET search_path = public;
ALTER FUNCTION public.i_am_person(uuid) SET search_path = public;
ALTER FUNCTION public.i_own_person(uuid) SET search_path = public;
ALTER FUNCTION public.person_is_unclaimed(uuid) SET search_path = public;

-- Item 13b: people may edit only their own name, photo and email on their profile.
-- Email changes are still checked against the sign-in by people_email_from_sign_in.
-- Claimed status, source, sign-in ids and the row id stay with the server.
REVOKE UPDATE ON public.people FROM authenticated;
GRANT UPDATE (name, avatar_url, email) ON public.people TO authenticated;

-- Item 10: limits on creating groups and looking people up by email.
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

  IF NOT app_private.consume_budget('create_my_group', requesting_user_id(), 20, 3600) THEN
    RAISE EXCEPTION 'Too many groups created. Try again in a little while.' USING ERRCODE = '53400';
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
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF requesting_user_id() IS NULL THEN
    RETURN;
  END IF;

  IF NOT app_private.consume_budget('find_person_by_email', requesting_user_id(), 60, 3600) THEN
    RAISE EXCEPTION 'Too many lookups. Try again in a little while.' USING ERRCODE = '53400';
  END IF;

  RETURN QUERY
  SELECT p.id, p.name, p.is_claimed
  FROM public.people AS p
  WHERE p.email IS NOT NULL
    AND lower(trim(p.email)) = lower(trim(p_email))
    AND p.source IS DISTINCT FROM 'deleted'
    AND app_private.i_can_see_person(p.id)
  ORDER BY p.is_claimed DESC
  LIMIT 1;
END;
$function$;
