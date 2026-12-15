-- Test helpers, loaded after the schema and migrations. Never shipped.
CREATE SCHEMA IF NOT EXISTS tests;
GRANT USAGE ON SCHEMA tests TO anon, authenticated;

-- Act as a signed-in user (Clerk subject + verified email), as the API would.
CREATE OR REPLACE FUNCTION tests.login(p_sub text, p_email text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims',
    json_build_object('sub', p_sub, 'email', p_email,
                      'email_verified', p_email IS NOT NULL, 'role', 'authenticated')::text,
    false);
$$;

CREATE OR REPLACE FUNCTION tests.check(p_ok boolean, p_what text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'FAILED: %', p_what;
  END IF;
  RAISE NOTICE 'ok - %', p_what;
END;
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO anon, authenticated;

-- A group owned by Olivia with Mia (signed up), Priya (typed name) and a
-- deleted account, an open link from Olivia, and Oscar signed up outside it.
CREATE OR REPLACE FUNCTION tests.seed()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.people (id, name, avatar_url, clerk_user_id, user_id, is_claimed, source, email) VALUES
    ('00000000-0000-0000-0000-0000000000a1', 'Olivia', '', 'user_olivia', 'user_olivia', true, 'self', 'olivia@example.com'),
    ('00000000-0000-0000-0000-0000000000a2', 'Mia',    '', 'user_mia',    'user_mia',    true, 'self', 'mia@example.com'),
    ('00000000-0000-0000-0000-0000000000a3', 'Oscar',  '', 'user_oscar',  'user_oscar',  true, 'self', 'oscar@example.com'),
    ('00000000-0000-0000-0000-0000000000b1', 'Priya',  '', NULL, NULL, false, 'manual', NULL),
    ('00000000-0000-0000-0000-0000000000b2', 'Deleted user', '', NULL, NULL, false, 'deleted', NULL);
  INSERT INTO public.groups (id, name, group_type, created_by, currency) VALUES
    ('00000000-0000-0000-0000-0000000000c1', 'Goa', 'other', '00000000-0000-0000-0000-0000000000a1', 'INR');
  INSERT INTO public.group_members (group_id, person_id) VALUES
    ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1'),
    ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a2'),
    ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1'),
    ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b2');
  INSERT INTO public.group_invites (group_id, invite_token, invited_by) VALUES
    ('00000000-0000-0000-0000-0000000000c1', 'open-link-olivia', '00000000-0000-0000-0000-0000000000a1');
END;
$$;
