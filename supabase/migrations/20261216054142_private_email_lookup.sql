-- Email lookup only finds people you already know.
--
-- Before: any signed-in user could type any email into find_person_by_email
-- and get back that person's id, name and whether they had signed up.
-- Now it only answers for people the caller can already see (themselves,
-- people in a group with them, and people in groups they created), and never
-- for a deleted account. For anyone else it answers nothing, exactly as for
-- an email that has never been used.
--
-- The app adds a stranger's email as a new name in the group and emails them
-- a link for that name. When they open it, signed up or not, they take over
-- that name through join_group, so no duplicate person is made.
CREATE OR REPLACE FUNCTION public.find_person_by_email(p_email text)
RETURNS TABLE(id uuid, name text, is_claimed boolean)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p.id, p.name, p.is_claimed
  FROM public.people AS p
  WHERE requesting_user_id() IS NOT NULL
    AND p.email IS NOT NULL
    AND lower(trim(p.email)) = lower(trim(p_email))
    AND p.source IS DISTINCT FROM 'deleted'
    AND app_private.i_can_see_person(p.id)
  ORDER BY p.is_claimed DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_person_by_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_person_by_email(text) TO authenticated, service_role;

-- A typed name no longer stores an email. Storing one either failed on an
-- email already in use or showed it back, and both told the caller whether
-- that email had an account. The app emails a name link instead, which keeps
-- the address on the invite. Typed names that already have an email keep it.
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

  -- p_email is accepted so installed apps keep working, and ignored.
  RETURN QUERY
  INSERT INTO people (name, email, avatar_url, is_claimed, clerk_user_id, source)
  VALUES (trim(p_name), NULL, COALESCE(p_avatar_url, ''), false, NULL, 'manual')
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.create_unclaimed_person(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_unclaimed_person(text, text, text) TO authenticated, service_role;
