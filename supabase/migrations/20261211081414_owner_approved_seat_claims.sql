-- Open group links no longer have to create a second person for someone the
-- owner already added by name. The joiner picks "which one is you"; that only
-- records a request. The group owner approves it, and only then does
-- app_private.claim_placeholder_into move the name-only member's expenses.
-- "I'm new" (no seat) keeps the old behaviour: join as a new member.

CREATE TABLE IF NOT EXISTS public.group_seat_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  -- Placeholder deleted on approval, so its requests go with it.
  seat_person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  claimant_person_id uuid NOT NULL REFERENCES public.people(id) ON DELETE CASCADE,
  invite_id uuid REFERENCES public.group_invites(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- One open request per person per group (a new pick replaces the old one).
  CONSTRAINT group_seat_claims_one_per_claimant UNIQUE (group_id, claimant_person_id)
);

CREATE INDEX IF NOT EXISTS group_seat_claims_group_idx ON public.group_seat_claims (group_id);
CREATE INDEX IF NOT EXISTS group_seat_claims_seat_idx ON public.group_seat_claims (seat_person_id);

-- Reached only through the SECURITY DEFINER functions below.
ALTER TABLE public.group_seat_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.group_seat_claims FROM PUBLIC, anon, authenticated;

-- Seat must still be a name-only member of this group.
CREATE OR REPLACE FUNCTION app_private.is_open_seat(p_group_id uuid, p_person_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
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
  );
$$;

REVOKE ALL ON FUNCTION app_private.is_open_seat(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Signature changes (p_seat_id), so drop the old one to avoid an ambiguous overload.
DROP FUNCTION IF EXISTS public.accept_group_invite(text);

CREATE FUNCTION public.accept_group_invite(p_token text, p_seat_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clerk_id text := public.requesting_user_id();
  v_person   public.people%ROWTYPE;
  v_invite   public.group_invites%ROWTYPE;
  v_group    public.groups%ROWTYPE;
  v_existing uuid;
  v_jwt_email text := app_private.verified_jwt_email();
  v_seat boolean := false;
BEGIN
  IF v_clerk_id IS NULL OR length(trim(v_clerk_id)) = 0 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Not authenticated');
  END IF;

  IF p_token IS NULL OR length(trim(p_token)) < 8 THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invalid invite');
  END IF;

  SELECT * INTO v_person
  FROM public.people
  WHERE clerk_user_id = v_clerk_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Person record not found');
  END IF;

  SELECT * INTO v_invite
  FROM public.group_invites
  WHERE invite_token = trim(p_token)
    AND COALESCE(is_active, true) = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    UPDATE public.group_invites SET is_active = false, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('success', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.current_uses >= v_invite.max_uses THEN
    RETURN jsonb_build_object('success', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.email_invites
    WHERE group_invite_id = v_invite.id AND status = 'pending'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.email_invites ei
    WHERE ei.group_invite_id = v_invite.id
      AND ei.status = 'pending'
      AND lower(trim(ei.email)) IN (
        SELECT lower(trim(candidate))
        FROM (VALUES (v_person.email), (v_jwt_email)) AS emails(candidate)
        WHERE candidate IS NOT NULL AND length(trim(candidate)) > 0
      )
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This invite was sent to a different email');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Group not found');
  END IF;

  -- Open link + "which one is you": record a request for the owner. Nothing moves yet.
  IF p_seat_id IS NOT NULL AND v_invite.for_person_id IS NULL THEN
    IF p_seat_id = v_person.id OR NOT app_private.is_open_seat(v_invite.group_id, p_seat_id) THEN
      RETURN jsonb_build_object('success', false, 'error', 'That member is no longer available to pick');
    END IF;

    INSERT INTO public.group_seat_claims (group_id, seat_person_id, claimant_person_id, invite_id)
    VALUES (v_invite.group_id, p_seat_id, v_person.id, v_invite.id)
    ON CONFLICT (group_id, claimant_person_id) DO UPDATE
      SET seat_person_id = EXCLUDED.seat_person_id,
          invite_id = EXCLUDED.invite_id,
          created_at = now();

    RETURN jsonb_build_object(
      'success', true,
      'pending', true,
      'group_id', v_invite.group_id,
      'group_name', v_group.name
    );
  END IF;

  v_seat := v_invite.for_person_id IS NOT NULL;
  IF v_seat AND v_invite.for_person_id IS DISTINCT FROM v_person.id THEN
    PERFORM app_private.claim_placeholder_into(v_invite.for_person_id, v_person.id);
  END IF;

  SELECT id INTO v_existing
  FROM public.group_members
  WHERE group_id = v_invite.group_id AND person_id = v_person.id
  LIMIT 1;

  IF v_existing IS NOT NULL AND NOT v_seat THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_member', true,
      'group_id', v_invite.group_id,
      'person_id', v_person.id
    );
  END IF;

  IF v_existing IS NULL THEN
    INSERT INTO public.group_members (group_id, person_id)
    VALUES (v_invite.group_id, v_person.id);
  END IF;

  UPDATE public.group_invites
  SET
    current_uses = COALESCE(current_uses, 0) + 1,
    updated_at = now(),
    is_active = CASE
      WHEN max_uses IS NOT NULL AND COALESCE(current_uses, 0) + 1 >= max_uses THEN false
      ELSE is_active
    END
  WHERE id = v_invite.id;

  IF v_person.email IS NOT NULL OR v_jwt_email IS NOT NULL THEN
    UPDATE public.email_invites
    SET
      status = 'accepted',
      accepted_at = now(),
      accepted_by = v_person.id
    WHERE group_invite_id = v_invite.id
      AND status = 'pending'
      AND lower(trim(email)) IN (
        SELECT lower(trim(candidate))
        FROM (VALUES (v_person.email), (v_jwt_email)) AS emails(candidate)
        WHERE candidate IS NOT NULL AND length(trim(candidate)) > 0
      );
  END IF;

  -- Joined some other way: any open request of theirs in this group is moot.
  DELETE FROM public.group_seat_claims
  WHERE group_id = v_invite.group_id AND claimant_person_id = v_person.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_member', v_existing IS NOT NULL AND NOT v_seat,
    'group_id', v_invite.group_id,
    'person_id', v_person.id,
    'group_name', v_group.name
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accept_group_invite(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_group_invite(text, uuid) TO authenticated;

-- Preview now lists name-only members (first names) for open links.
CREATE OR REPLACE FUNCTION public.get_invite_preview(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.group_invites%ROWTYPE;
  v_group public.groups%ROWTYPE;
  v_inviter public.people%ROWTYPE;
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

  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  IF v_invite.expires_at IS NOT NULL AND v_invite.expires_at <= now() THEN
    UPDATE public.group_invites SET is_active = false, updated_at = now() WHERE id = v_invite.id;
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has expired');
  END IF;

  IF v_invite.max_uses IS NOT NULL AND v_invite.current_uses >= v_invite.max_uses THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite has reached maximum usage limit');
  END IF;

  SELECT * INTO v_group FROM public.groups WHERE id = v_invite.group_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('is_valid', false, 'error', 'Invite not found or expired');
  END IF;

  SELECT * INTO v_inviter FROM public.people WHERE id = v_invite.invited_by;

  v_seat_name := NULL;
  IF v_invite.for_person_id IS NOT NULL THEN
    SELECT split_part(p.name, ' ', 1) INTO v_seat_name
    FROM public.people p
    WHERE p.id = v_invite.for_person_id;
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
      'group_type', v_group.group_type
    ),
    'inviter', CASE WHEN v_inviter.id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', v_inviter.name
    ) END,
    'seat_name', v_seat_name,
    'open_seats', v_open_seats
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_invite_preview(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_invite_preview(text) TO anon, authenticated;

-- Caller's person id, if they created this group.
CREATE OR REPLACE FUNCTION app_private.my_owned_group_person(p_group_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.id
  FROM public.people p
  JOIN public.groups g ON g.created_by = p.id
  WHERE g.id = p_group_id
    AND p.clerk_user_id = public.requesting_user_id()
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION app_private.my_owned_group_person(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_group_seat_claims(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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
      'created_at', c.created_at
    ) ORDER BY c.created_at)
    FROM public.group_seat_claims c
    JOIN public.people seat ON seat.id = c.seat_person_id
    JOIN public.people who ON who.id = c.claimant_person_id
    WHERE c.group_id = p_group_id
  ), '[]'::jsonb);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.list_group_seat_claims(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_group_seat_claims(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_group_seat_claim(p_claim_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claim public.group_seat_claims%ROWTYPE;
BEGIN
  SELECT * INTO v_claim
  FROM public.group_seat_claims
  WHERE id = p_claim_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'This request is no longer open');
  END IF;

  IF app_private.my_owned_group_person(v_claim.group_id) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can approve this');
  END IF;

  IF NOT app_private.is_open_seat(v_claim.group_id, v_claim.seat_person_id) THEN
    DELETE FROM public.group_seat_claims WHERE id = v_claim.id;
    RETURN jsonb_build_object('success', false, 'error', 'That member''s spot was already taken');
  END IF;

  -- claim_placeholder_into merges the seat in every group it belongs to, so the
  -- approver must own all of them.
  IF EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.person_id = v_claim.seat_person_id
      AND app_private.my_owned_group_person(gm.group_id) IS NULL
  ) THEN
    RETURN jsonb_build_object('success', false, 'error', 'This member is also in a group you don''t own. Use a Connect link instead.');
  END IF;

  -- Moves membership and expenses, then deletes the placeholder; the cascade
  -- removes this request and any rival requests for the same seat.
  PERFORM app_private.claim_placeholder_into(v_claim.seat_person_id, v_claim.claimant_person_id);

  INSERT INTO public.group_members (group_id, person_id)
  SELECT v_claim.group_id, v_claim.claimant_person_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.group_members
    WHERE group_id = v_claim.group_id AND person_id = v_claim.claimant_person_id
  );

  IF v_claim.invite_id IS NOT NULL THEN
    UPDATE public.group_invites
    SET current_uses = COALESCE(current_uses, 0) + 1, updated_at = now()
    WHERE id = v_claim.invite_id;
  END IF;

  DELETE FROM public.group_seat_claims
  WHERE group_id = v_claim.group_id AND claimant_person_id = v_claim.claimant_person_id;

  RETURN jsonb_build_object('success', true, 'group_id', v_claim.group_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.approve_group_seat_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_group_seat_claim(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.reject_group_seat_claim(p_claim_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_group uuid;
BEGIN
  SELECT group_id INTO v_group FROM public.group_seat_claims WHERE id = p_claim_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', true);
  END IF;

  IF app_private.my_owned_group_person(v_group) IS NULL THEN
    RETURN jsonb_build_object('success', false, 'error', 'Only the group owner can decline this');
  END IF;

  DELETE FROM public.group_seat_claims WHERE id = p_claim_id;
  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reject_group_seat_claim(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_group_seat_claim(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
