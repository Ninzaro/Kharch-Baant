-- UNDO SCRIPT. Running this reverses the migration of the same name and
-- reopens what it fixed. See docs/rollback-runbook.md before using it.
-- Backup of Gandiva functions before 20261215160000_private_email_lookup (taken 2026-12-15).
-- Run this to undo the migration.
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
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.create_unclaimed_person(p_name text, p_email text DEFAULT NULL::text, p_avatar_url text DEFAULT ''::text)
 RETURNS SETOF people
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF requesting_user_id() IS NULL OR length(trim(requesting_user_id())) = 0 THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) = 0 THEN
    RAISE EXCEPTION 'Name required' USING ERRCODE = '23514';
  END IF;
  RETURN QUERY
  INSERT INTO people (name, email, avatar_url, is_claimed, clerk_user_id, source)
  VALUES (trim(p_name), NULLIF(lower(trim(COALESCE(p_email, ''))), ''), COALESCE(p_avatar_url, ''), false, NULL, 'manual')
  RETURNING *;
END;
$function$;
