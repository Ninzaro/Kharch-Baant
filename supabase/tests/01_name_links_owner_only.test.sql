-- Rule 3: only the owner makes a link for one typed name, and other members
-- can't see one. (Audit: a member made a name link and took over Priya.)
BEGIN;
SELECT tests.seed();
SET ROLE authenticated;

SELECT tests.login('user_mia', 'mia@example.com');
DO $$ BEGIN
  INSERT INTO public.group_invites (group_id, invite_token, invited_by, for_person_id)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'mia-made-priya-link',
          '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b1');
  PERFORM tests.check(false, 'a member can''t make a name link');
EXCEPTION WHEN insufficient_privilege OR check_violation THEN
  PERFORM tests.check(true, 'a member can''t make a name link');
END $$;

-- A member can still share the group link.
INSERT INTO public.group_invites (group_id, invite_token, invited_by)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'mia-open-link', '00000000-0000-0000-0000-0000000000a2');
SELECT tests.check(true, 'a member can make the group link');

-- A member can't make a link in someone else's name.
DO $$ BEGIN
  INSERT INTO public.group_invites (group_id, invite_token, invited_by)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'mia-as-olivia', '00000000-0000-0000-0000-0000000000a1');
  PERFORM tests.check(false, 'a member can''t make a link as the owner');
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM tests.check(true, 'a member can''t make a link as the owner');
END $$;

SELECT tests.login('user_olivia', 'olivia@example.com');
INSERT INTO public.group_invites (group_id, invite_token, invited_by, for_person_id)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'olivia-priya-link',
        '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
SELECT tests.check(true, 'the owner can make a name link');

SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.group_invites WHERE invite_token = 'olivia-priya-link'),
  'a member can''t see the owner''s name link');
SELECT tests.check(
  EXISTS (SELECT 1 FROM public.group_invites WHERE invite_token = 'open-link-olivia'),
  'a member can see the group link');

-- A member can't switch off the owner's link.
UPDATE public.group_invites SET is_active = false WHERE invite_token = 'open-link-olivia';
RESET ROLE;
SELECT tests.check(
  (SELECT is_active FROM public.group_invites WHERE invite_token = 'open-link-olivia'),
  'a member can''t switch off the owner''s link');

-- Oscar uses the owner's name link: he takes Priya's place at once.
SET ROLE authenticated;
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  (public.join_group('olivia-priya-link') ->> 'success')::boolean
  AND (public.join_group('olivia-priya-link') ->> 'pending') IS NULL,
  'an owner-made name link joins at once');
RESET ROLE;
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-0000000000b1')
  AND EXISTS (SELECT 1 FROM public.group_members
              WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
                AND person_id = '00000000-0000-0000-0000-0000000000a3'),
  'Oscar now holds Priya''s place');

-- A name link someone other than the owner made earlier no longer works.
INSERT INTO public.people (id, name, avatar_url, source) VALUES
  ('00000000-0000-0000-0000-0000000000b3', 'Ravi', '', 'manual');
INSERT INTO public.group_members (group_id, person_id) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b3');
ALTER TABLE public.group_invites DISABLE TRIGGER group_invites_seat_check;
INSERT INTO public.group_invites (group_id, invite_token, invited_by, for_person_id, max_uses)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'old-mia-ravi-link',
        '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b3', 1);
ALTER TABLE public.group_invites ENABLE TRIGGER group_invites_seat_check;
INSERT INTO public.people (id, name, avatar_url, clerk_user_id, user_id, is_claimed, source) VALUES
  ('00000000-0000-0000-0000-0000000000a4', 'Eve', '', 'user_eve', 'user_eve', true, 'self');
SET ROLE authenticated;
SELECT tests.login('user_eve');
SELECT tests.check(
  public.join_group('old-mia-ravi-link') ->> 'error' = 'Invite not found or expired',
  'an old name link made by a member no longer works');
ROLLBACK;
