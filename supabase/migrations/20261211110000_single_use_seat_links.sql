-- A link made for one named member ("Connect") must never become an open
-- group link. Before this change it could:
--   * when its person was claimed another way, claim_placeholder_into cleared
--     for_person_id on the link but left it active;
--   * when its person was deleted, the foreign key set for_person_id to NULL
--     and left it active;
--   * a person link saved with no use limit, or edited later, could be used
--     more than once.
-- Now a person link is always single-use, and a link that loses its person is
-- switched off instead of turning into an open link.

CREATE OR REPLACE FUNCTION app_private.group_invites_seat_check()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD.for_person_id IS NOT NULL
    AND NEW.for_person_id IS NULL
  THEN
    NEW.is_active := false;
    RETURN NEW;
  END IF;

  IF NEW.for_person_id IS NULL THEN
    RETURN NEW;
  END IF;

  NEW.max_uses := 1;

  IF TG_OP = 'UPDATE' AND NEW.for_person_id IS NOT DISTINCT FROM OLD.for_person_id THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.people p
    WHERE p.id = NEW.for_person_id
      AND COALESCE(p.is_claimed, false) = false
      AND p.clerk_user_id IS NULL
      AND p.auth_user_id IS NULL
      AND p.user_id IS NULL
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = NEW.group_id
      AND gm.person_id = NEW.for_person_id
  ) THEN
    RAISE EXCEPTION 'Invite seat must be an unclaimed member of this group' USING ERRCODE = '23514';
  END IF;

  UPDATE public.group_invites
  SET is_active = false, updated_at = now()
  WHERE for_person_id = NEW.for_person_id
    AND COALESCE(is_active, true) = true
    AND id IS DISTINCT FROM NEW.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS group_invites_seat_check ON public.group_invites;
CREATE TRIGGER group_invites_seat_check
  BEFORE INSERT OR UPDATE OF for_person_id, max_uses ON public.group_invites
  FOR EACH ROW
  EXECUTE FUNCTION app_private.group_invites_seat_check();

REVOKE ALL ON FUNCTION app_private.group_invites_seat_check() FROM PUBLIC, anon, authenticated;

-- Existing person links: keep them single-use.
UPDATE public.group_invites
SET max_uses = 1
WHERE for_person_id IS NOT NULL
  AND (max_uses IS NULL OR max_uses <> 1);
