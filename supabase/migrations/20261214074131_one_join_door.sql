-- One way into a group.
--
-- Before this change a person could get into a group five different ways, and
-- each way checked different things. This migration puts every join behind one
-- function, join_group, and closes the invite issues from the 14 Dec security
-- audit:
--   * only the group owner can make a link for one typed name; other members
--     can share the group link but can't see or make name links;
--   * deleted accounts are former members: never offered as a name to pick and
--     never claimable;
--   * a member the owner removed can't rejoin through an old link; they can
--     only ask, and the owner decides;
--   * a link stops working when the person who made it is no longer in the
--     group; the owner can switch all of a group's links off at once;
--   * new links last 7 days unless the app asks for less;
--   * email checks use only the verified sign-in email, and the profile email
--     can only be set to that address;
--   * an owner can require approval for every new member;
--   * a joiner whose request was declined can find out.
--
-- accept_group_invite, approve_group_seat_claim and reject_group_seat_claim
-- stay, so app versions already installed keep working, but they now go
-- through the same rules.

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS approve_new_members boolean NOT NULL DEFAULT false;

ALTER TABLE public.group_invites
  ALTER COLUMN expires_at SET DEFAULT (now() + interval '7 days');

-- A request with no seat is a plain "let me in" request: the group needs
-- approval, or the person was removed earlier.
ALTER TABLE public.group_seat_claims
  ALTER COLUMN seat_person_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS declined_at timestamptz;

CREATE TABLE IF NOT EXISTS public.group_removals (
  group_id   uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  person_id  uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  removed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, person_id)
);
ALTER TABLE public.group_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.group_removals FROM anon, authenticated;
GRANT ALL ON TABLE public.group_removals TO service_role;

------------------------------------------------------------------------------
-- Helpers
------------------------------------------------------------------------------

-- A typed name someone can still take over in this group. Deleted accounts,
-- names that own a group and names already linked to an account are not.
CREATE OR REPLACE FUNCTION app_private.is_open_seat(p_group_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    JOIN public.people p ON p.id = gm.person_id
    WHERE gm.group_id = p_group_id
      AND gm.person_id = p_person_id
      AND COALESCE(p.is_claimed, false) = false
      AND p.clerk_user_id IS NULL
      AND p.auth_user_id IS NULL
      AND p.user_id IS NULL
      AND p.source IS DISTINCT FROM 'deleted'
      AND NOT EXISTS (SELECT 1 FROM public.groups g WHERE g.created_by = p.id)
  );
$$;

-- A link still works only while whoever made it is in the group, and a name
-- link only while the group owner made it.
CREATE OR REPLACE FUNCTION app_private.invite_maker_ok(p_invite public.group_invites)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_invite.for_person_id IS NOT NULL THEN EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = p_invite.group_id AND g.created_by = p_invite.invited_by
    )
    ELSE EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = p_invite.group_id AND g.created_by = p_invite.invited_by
    ) OR EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = p_invite.group_id AND gm.person_id = p_invite.invited_by
    )
  END;
$$;
REVOKE ALL ON FUNCTION app_private.invite_maker_ok(public.group_invites) FROM PUBLIC, anon, authenticated;

------------------------------------------------------------------------------
-- Links
------------------------------------------------------------------------------

-- Name links: single use, owner only, and only for a name that is still open.
CREATE OR REPLACE FUNCTION app_private.group_invites_seat_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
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
    SELECT 1 FROM public.groups g
    WHERE g.id = NEW.group_id AND g.created_by = NEW.invited_by
  ) THEN
    RAISE EXCEPTION 'Only the group owner can make a link for one member' USING ERRCODE = '42501';
  END IF;

  IF NOT app_private.is_open_seat(NEW.group_id, NEW.for_person_id) THEN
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

DROP POLICY IF EXISTS "Members can view group invites" ON public.group_invites;
DROP POLICY IF EXISTS "Members can create group invites" ON public.group_invites;
DROP POLICY IF EXISTS "Members can update group invites" ON public.group_invites;
DROP POLICY IF EXISTS "Members can delete group invites" ON public.group_invites;

-- Members see the group links; name links are visible to the owner only, so a
-- member can't copy one and take over that name.
CREATE POLICY "Members can view group invites" ON public.group_invites
  FOR SELECT TO authenticated
  USING (
    app_private.i_created_group(group_id)
    OR (app_private.i_am_member_of(group_id) AND for_person_id IS NULL)
  );

CREATE POLICY "Members can create group invites" ON public.group_invites
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.i_am_person(invited_by)
    AND (
      app_private.i_created_group(group_id)
      OR (app_private.i_am_member_of(group_id) AND for_person_id IS NULL)
    )
  );

CREATE POLICY "Members can update group invites" ON public.group_invites
  FOR UPDATE TO authenticated
  USING (app_private.i_created_group(group_id) OR app_private.i_am_person(invited_by))
  WITH CHECK (
    app_private.i_created_group(group_id)
    OR (app_private.i_am_person(invited_by) AND for_person_id IS NULL)
  );

CREATE POLICY "Members can delete group invites" ON public.group_invites
  FOR DELETE TO authenticated
  USING (app_private.i_created_group(group_id) OR app_private.i_am_person(invited_by));

-- Email invites: anyone in the group can send one for a link they made; only
-- the owner or the sender can change or remove it.
DROP POLICY IF EXISTS "Members can insert email invites" ON public.email_invites;
DROP POLICY IF EXISTS "Members can update email invites" ON public.email_invites;
DROP POLICY IF EXISTS "Members can delete email invites" ON public.email_invites;

CREATE POLICY "Members can insert email invites" ON public.email_invites
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.i_am_person(invited_by)
    AND (app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id))
  );

CREATE POLICY "Members can update email invites" ON public.email_invites
  FOR UPDATE TO authenticated
  USING (app_private.i_created_group(group_id) OR app_private.i_am_person(invited_by))
  WITH CHECK (app_private.i_created_group(group_id) OR app_private.i_am_person(invited_by));

CREATE POLICY "Members can delete email invites" ON public.email_invites
  FOR DELETE TO authenticated
  USING (app_private.i_created_group(group_id) OR app_private.i_am_person(invited_by));

-- Owner switches every link of the group off at once.
CREATE OR REPLACE FUNCTION public.reset_group_links(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF app_private.my_owned_group_person(p_group_id) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can reset links');
  END IF;

  UPDATE public.group_invites
  SET is_active = false, updated_at = now()
  WHERE group_id = p_group_id AND COALESCE(is_active, true) = true;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  RETURN jsonb_build_object('success', true, 'links_switched_off', v_count);
END;
$$;
REVOKE ALL ON FUNCTION public.reset_group_links(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reset_group_links(uuid) TO authenticated, service_role;

-- Owner turns "approve new members" on or off.
CREATE OR REPLACE FUNCTION public.set_group_join_approval(p_group_id uuid, p_required boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF app_private.my_owned_group_person(p_group_id) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can change this');
  END IF;
  UPDATE public.groups SET approve_new_members = COALESCE(p_required, false), updated_at = now()
  WHERE id = p_group_id;
  RETURN jsonb_build_object('success', true);
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_join_approval(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_group_join_approval(uuid, boolean) TO authenticated, service_role;

------------------------------------------------------------------------------
-- Profile email: only the verified sign-in email
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.people_email_from_sign_in()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
    AND NEW.email IS DISTINCT FROM OLD.email
    AND NEW.email IS NOT NULL
    AND lower(trim(NEW.email)) IS DISTINCT FROM app_private.verified_jwt_email()
  THEN
    RAISE EXCEPTION 'Your email comes from your sign-in and can''t be changed here' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS people_email_from_sign_in ON public.people;
CREATE TRIGGER people_email_from_sign_in
  BEFORE UPDATE OF email ON public.people
  FOR EACH ROW EXECUTE FUNCTION app_private.people_email_from_sign_in();

------------------------------------------------------------------------------
-- Removal
------------------------------------------------------------------------------

-- When the owner removes a signed-up member, remember it so old links don't
-- let them back in. Leaving on your own, and typed names, don't count.
CREATE OR REPLACE FUNCTION app_private.remember_group_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clerk text;
BEGIN
  SELECT clerk_user_id INTO v_clerk FROM public.people WHERE id = OLD.person_id;
  IF v_clerk IS NULL THEN
    RETURN OLD;
  END IF;
  IF v_clerk IS NOT DISTINCT FROM public.requesting_user_id() THEN
    RETURN OLD;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.groups WHERE id = OLD.group_id) THEN
    RETURN OLD;
  END IF;

  INSERT INTO public.group_removals (group_id, person_id)
  VALUES (OLD.group_id, OLD.person_id)
  ON CONFLICT (group_id, person_id) DO UPDATE SET removed_at = now();

  -- Their open requests in this group end with the removal.
  DELETE FROM public.group_seat_claims
  WHERE group_id = OLD.group_id AND claimant_person_id = OLD.person_id;

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS group_members_remember_removal ON public.group_members;
CREATE TRIGGER group_members_remember_removal
  AFTER DELETE ON public.group_members
  FOR EACH ROW EXECUTE FUNCTION app_private.remember_group_removal();

------------------------------------------------------------------------------
-- The one door
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.join_group(p_token text, p_name_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clerk_id text := public.requesting_user_id();
  v_jwt_email text := app_private.verified_jwt_email();
  v_person public.people%ROWTYPE;
  v_invite public.group_invites%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_seat uuid;
  v_member boolean;
  v_removed boolean;
  v_reason text;
BEGIN
  IF v_clerk_id IS NULL OR length(trim(v_clerk_id)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF p_token IS NULL OR length(trim(p_token)) < 8 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invite');
  END IF;

  SELECT * INTO v_person FROM public.people WHERE clerk_user_id = v_clerk_id LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Person record not found');
  END IF;

  SELECT * INTO v_invite
  FROM public.group_invites
  WHERE invite_token = trim(p_token)
    AND COALESCE(is_active, true) = true
  FOR UPDATE;

  IF NOT FOUND OR NOT app_private.invite_maker_ok(v_invite) THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    UPDATE public.group_invites SET is_active = false, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('success', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND COALESCE(v_invite.current_uses, 0) >= v_invite.max_uses THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  -- A link sent to particular email addresses works only for those addresses,
  -- checked against the verified sign-in email alone.
  IF EXISTS (
    SELECT 1 FROM public.email_invites
    WHERE group_invite_id = v_invite.id AND status = 'pending'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.email_invites
    WHERE group_invite_id = v_invite.id
      AND status = 'pending'
      AND v_jwt_email IS NOT NULL
      AND lower(trim(email)) = v_jwt_email
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This invite was sent to a different email');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Group not found');
  END IF;

  IF v_invite.for_person_id IS NOT NULL AND p_name_id IS NOT NULL
     AND p_name_id IS DISTINCT FROM v_invite.for_person_id THEN
    RETURN jsonb_build_object('success', false, 'error', 'This link is for a different member');
  END IF;
  v_seat := COALESCE(v_invite.for_person_id, p_name_id);

  v_member := EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = v_group.id AND person_id = v_person.id
  );

  IF v_member AND v_seat IS NULL THEN
    RETURN jsonb_build_object(
      'success', true, 'already_member', true,
      'group_id', v_group.id, 'group_name', v_group.name, 'person_id', v_person.id
    );
  END IF;

  IF v_seat IS NOT NULL AND (v_seat = v_person.id OR NOT app_private.is_open_seat(v_group.id, v_seat)) THEN
    RETURN jsonb_build_object('success', false, 'error', 'That member is no longer available to pick');
  END IF;

  v_removed := EXISTS (
    SELECT 1 FROM public.group_removals
    WHERE group_id = v_group.id AND person_id = v_person.id
  );

  -- Ask the owner when: the joiner was removed earlier, the pick is a name
  -- the owner didn't link to them, or the group approves every new member.
  IF v_removed THEN
    v_reason := 'removed';
  ELSIF v_seat IS NOT NULL AND v_invite.for_person_id IS NULL THEN
    v_reason := 'name_pick';
  ELSIF v_seat IS NOT NULL AND EXISTS (
    -- A name that also sits in a group with another owner can't be taken over
    -- here; claiming it would change that other group too.
    SELECT 1 FROM public.group_members gm
    JOIN public.groups g ON g.id = gm.group_id
    WHERE gm.person_id = v_seat AND g.created_by IS DISTINCT FROM v_group.created_by
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This member is also in another group. Ask the owner to add you instead.');
  ELSIF v_seat IS NULL AND v_group.approve_new_members AND NOT v_member THEN
    v_reason := 'approval';
  END IF;

  IF v_reason IS NOT NULL THEN
    INSERT INTO public.group_seat_claims (group_id, seat_person_id, claimant_person_id, invite_id)
    VALUES (v_group.id, v_seat, v_person.id, v_invite.id)
    ON CONFLICT (group_id, claimant_person_id) DO UPDATE
      SET seat_person_id = EXCLUDED.seat_person_id,
          invite_id = EXCLUDED.invite_id,
          declined_at = NULL,
          created_at = now();

    RETURN jsonb_build_object(
      'success', true, 'pending', true, 'reason', v_reason,
      'group_id', v_group.id, 'group_name', v_group.name
    );
  END IF;

  -- Owner-made name link: the joiner takes that name now.
  IF v_seat IS NOT NULL THEN
    PERFORM app_private.claim_placeholder_into(v_seat, v_person.id);
  END IF;

  INSERT INTO public.group_members (group_id, person_id)
  SELECT v_group.id, v_person.id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.group_members WHERE group_id = v_group.id AND person_id = v_person.id
  );

  UPDATE public.group_invites
  SET current_uses = COALESCE(current_uses, 0) + 1,
      updated_at = now(),
      is_active = CASE
        WHEN max_uses IS NOT NULL AND COALESCE(current_uses, 0) + 1 >= max_uses THEN false
        ELSE is_active
      END
  WHERE id = v_invite.id;

  IF v_jwt_email IS NOT NULL THEN
    UPDATE public.email_invites
    SET status = 'accepted', accepted_at = now(), accepted_by = v_person.id
    WHERE group_invite_id = v_invite.id
      AND status = 'pending'
      AND lower(trim(email)) = v_jwt_email;
  END IF;

  DELETE FROM public.group_seat_claims
  WHERE group_id = v_group.id AND claimant_person_id = v_person.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_member', false,
    'group_id', v_group.id,
    'group_name', v_group.name,
    'person_id', v_person.id
  );
END;
$$;
REVOKE ALL ON FUNCTION public.join_group(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group(text, uuid) TO authenticated, service_role;

-- Installed app versions call this; it now goes through the same door.
CREATE OR REPLACE FUNCTION public.accept_group_invite(p_token text, p_seat_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.join_group(p_token, p_seat_id);
$$;

------------------------------------------------------------------------------
-- Owner decides requests
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decide_join_request(p_request_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req public.group_seat_claims%ROWTYPE;
  v_owner uuid;
BEGIN
  SELECT * INTO v_req FROM public.group_seat_claims
  WHERE id = p_request_id AND declined_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'This request is no longer open');
  END IF;

  v_owner := app_private.my_owned_group_person(v_req.group_id);
  IF v_owner IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can decide this');
  END IF;

  IF NOT COALESCE(p_approve, false) THEN
    UPDATE public.group_seat_claims SET declined_at = now() WHERE id = v_req.id;
    RETURN jsonb_build_object('success', true, 'declined', true);
  END IF;

  IF v_req.seat_person_id IS NOT NULL THEN
    IF NOT app_private.is_open_seat(v_req.group_id, v_req.seat_person_id) THEN
      DELETE FROM public.group_seat_claims WHERE id = v_req.id;
      RETURN jsonb_build_object('success', false, 'error', 'That member''s spot was already taken');
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      WHERE gm.person_id = v_req.seat_person_id AND g.created_by IS DISTINCT FROM v_owner
    ) THEN
      RETURN jsonb_build_object('success', false, 'error', 'This member is also in a group you don''t own.');
    END IF;

    PERFORM app_private.claim_placeholder_into(v_req.seat_person_id, v_req.claimant_person_id);
  END IF;

  INSERT INTO public.group_members (group_id, person_id)
  SELECT v_req.group_id, v_req.claimant_person_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = v_req.group_id AND person_id = v_req.claimant_person_id
  );

  DELETE FROM public.group_removals
  WHERE group_id = v_req.group_id AND person_id = v_req.claimant_person_id;

  IF v_req.invite_id IS NOT NULL THEN
    UPDATE public.group_invites
    SET current_uses = COALESCE(current_uses, 0) + 1, updated_at = now()
    WHERE id = v_req.invite_id;
  END IF;

  DELETE FROM public.group_seat_claims
  WHERE group_id = v_req.group_id AND claimant_person_id = v_req.claimant_person_id;

  RETURN jsonb_build_object('success', true, 'group_id', v_req.group_id);
END;
$$;
REVOKE ALL ON FUNCTION public.decide_join_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_join_request(uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.approve_group_seat_claim(p_claim_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.decide_join_request(p_claim_id, true);
$$;

CREATE OR REPLACE FUNCTION public.reject_group_seat_claim(p_claim_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.decide_join_request(p_claim_id, false);
$$;

-- Open requests for the owner. seat_name is null for a plain join request.
CREATE OR REPLACE FUNCTION public.list_group_seat_claims(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF app_private.my_owned_group_person(p_group_id) IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id,
      'seat_person_id', c.seat_person_id,
      'seat_name', seat.name,
      'claimant_person_id', c.claimant_person_id,
      'claimant_name', who.name,
      'claimant_email', who.email,
      'was_removed', EXISTS (
        SELECT 1 FROM public.group_removals r
        WHERE r.group_id = c.group_id AND r.person_id = c.claimant_person_id
      ),
      'created_at', c.created_at
    ) ORDER BY c.created_at)
    FROM public.group_seat_claims c
    LEFT JOIN public.people seat ON seat.id = c.seat_person_id
    JOIN public.people who ON who.id = c.claimant_person_id
    WHERE c.group_id = p_group_id
      AND c.declined_at IS NULL
  ), '[]'::jsonb);
END;
$$;

-- The joiner's own requests, so the app can say when one was declined.
CREATE OR REPLACE FUNCTION public.my_join_requests()
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'group_id', c.group_id,
    'group_name', g.name,
    'status', CASE WHEN c.declined_at IS NULL THEN 'pending' ELSE 'declined' END,
    'created_at', c.created_at
  ) ORDER BY c.created_at), '[]'::jsonb)
  FROM public.group_seat_claims c
  JOIN public.people me ON me.id = c.claimant_person_id
  JOIN public.groups g ON g.id = c.group_id
  WHERE me.clerk_user_id = public.requesting_user_id();
$$;
REVOKE ALL ON FUNCTION public.my_join_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_join_requests() TO authenticated, service_role;

-- The joiner cancels a request, or clears a declined one after seeing it.
CREATE OR REPLACE FUNCTION public.dismiss_join_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH gone AS (
    DELETE FROM public.group_seat_claims c
    USING public.people me
    WHERE c.id = p_request_id
      AND me.id = c.claimant_person_id
      AND me.clerk_user_id = public.requesting_user_id()
    RETURNING c.id
  )
  SELECT jsonb_build_object('success', true, 'removed', (SELECT count(*) FROM gone));
$$;
REVOKE ALL ON FUNCTION public.dismiss_join_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_join_request(uuid) TO authenticated, service_role;

------------------------------------------------------------------------------
-- Preview for the join screen
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.group_invites%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_inviter public.people%ROWTYPE;
  v_owner_name text;
  v_seat_name text;
  v_open_seats jsonb := '[]'::jsonb;
BEGIN
  IF p_token IS NULL OR length(trim(p_token)) < 8 THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  SELECT * INTO v_invite
  FROM public.group_invites
  WHERE invite_token = trim(p_token)
    AND COALESCE(is_active, true) = true
  LIMIT 1;

  IF NOT FOUND OR NOT app_private.invite_maker_ok(v_invite) THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND COALESCE(v_invite.current_uses, 0) >= v_invite.max_uses THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  SELECT * INTO v_inviter FROM public.people WHERE id = v_invite.invited_by;
  SELECT split_part(p.name, ' ', 1) INTO v_owner_name FROM public.people p WHERE p.id = v_group.created_by;

  IF v_invite.for_person_id IS NOT NULL THEN
    SELECT split_part(p.name, ' ', 1) INTO v_seat_name
    FROM public.people p WHERE p.id = v_invite.for_person_id;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'name', split_part(p.name, ' ', 1)) ORDER BY p.name), '[]'::jsonb)
    INTO v_open_seats
    FROM public.group_members gm
    JOIN public.people p ON p.id = gm.person_id
    WHERE gm.group_id = v_invite.group_id
      AND app_private.is_open_seat(v_invite.group_id, p.id);
  END IF;

  RETURN jsonb_build_object(
    'is_valid', true,
    'invite', jsonb_build_object(
      'expires_at', v_invite.expires_at,
      'max_uses', v_invite.max_uses,
      'current_uses', v_invite.current_uses
    ),
    'group', jsonb_build_object(
      'id', v_group.id,
      'name', v_group.name,
      'currency', v_group.currency,
      'group_type', v_group.group_type,
      'approve_new_members', v_group.approve_new_members
    ),
    'inviter', CASE WHEN v_inviter.id IS NULL THEN NULL ELSE jsonb_build_object('name', v_inviter.name) END,
    'owner_name', v_owner_name,
    'seat_name', v_seat_name,
    'open_seats', v_open_seats
  );
END;
$$;

------------------------------------------------------------------------------
-- Former members: a deleted account can never be taken over
------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION app_private.claim_placeholder_into(p_from uuid, p_to uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_group uuid;
  v_seat public.people%ROWTYPE;
BEGIN
  IF p_from IS NOT DISTINCT FROM p_to THEN
    RETURN;
  END IF;

  SELECT * INTO v_seat
  FROM public.people
  WHERE id = p_from
  FOR UPDATE;

  IF NOT FOUND
     OR COALESCE(v_seat.is_claimed, false)
     OR v_seat.clerk_user_id IS NOT NULL
     OR v_seat.auth_user_id IS NOT NULL
     OR v_seat.user_id IS NOT NULL
     OR v_seat.source = 'deleted'
     OR EXISTS (SELECT 1 FROM public.groups g WHERE g.created_by = p_from) THEN
    RAISE EXCEPTION 'This seat was already taken.' USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('kharch.skip_history', 'on', true);

  FOR v_group IN
    SELECT gm.group_id
    FROM public.group_members gm
    WHERE gm.person_id = p_from
    FOR UPDATE
  LOOP
    IF EXISTS (
      SELECT 1 FROM public.group_members
      WHERE group_id = v_group AND person_id = p_to
    ) THEN
      DELETE FROM public.group_members
      WHERE group_id = v_group AND person_id = p_from;
    ELSE
      UPDATE public.group_members
      SET person_id = p_to
      WHERE group_id = v_group AND person_id = p_from;
    END IF;
  END LOOP;

  UPDATE public.transactions t
  SET
    paid_by_id = CASE WHEN t.paid_by_id = p_from THEN p_to ELSE t.paid_by_id END,
    created_by = CASE WHEN t.created_by = p_from THEN p_to ELSE t.created_by END,
    split_participants = app_private.retarget_person_array(
      t.split_participants,
      p_from::text,
      p_to::text,
      CASE WHEN t.split_mode = 'equal' THEN 'equal' ELSE 'sum' END
    ),
    payers = CASE
      WHEN t.payers IS NULL THEN NULL
      ELSE app_private.retarget_person_array(t.payers, p_from::text, p_to::text, 'payers')
    END
  WHERE t.paid_by_id = p_from
     OR t.created_by = p_from
     OR t.split_participants::text LIKE '%' || p_from::text || '%'
     OR COALESCE(t.payers::text, '') LIKE '%' || p_from::text || '%';

  PERFORM set_config('kharch.skip_history', 'off', true);

  UPDATE public.recurring_expenses r
  SET
    paid_by_id = CASE WHEN r.paid_by_id = p_from THEN p_to ELSE r.paid_by_id END,
    split_participants = app_private.retarget_person_array(
      r.split_participants,
      p_from::text,
      p_to::text,
      CASE WHEN r.split_mode = 'equal' THEN 'equal' ELSE 'sum' END
    ),
    payers = CASE
      WHEN r.payers IS NULL THEN NULL
      ELSE app_private.retarget_person_array(r.payers, p_from::text, p_to::text, 'payers')
    END
  WHERE r.paid_by_id = p_from
     OR r.split_participants::text LIKE '%' || p_from::text || '%'
     OR COALESCE(r.payers::text, '') LIKE '%' || p_from::text || '%';

  -- No ownership move: a name that owns a group is refused above.
  UPDATE public.group_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.group_invites SET for_person_id = NULL WHERE for_person_id = p_from;
  UPDATE public.email_invites SET invited_by = p_to WHERE invited_by = p_from;
  UPDATE public.email_invites SET accepted_by = p_to WHERE accepted_by = p_from;

  DELETE FROM public.people WHERE id = p_from;
END;
$$;
