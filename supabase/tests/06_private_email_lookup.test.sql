-- Rule 8: email lookup only finds people you already know.
BEGIN;
SELECT tests.seed();
RESET ROLE;
UPDATE public.people SET email = 'priya@example.com' WHERE id = '00000000-0000-0000-0000-0000000000b1';

SET ROLE authenticated;
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.find_person_by_email('olivia@example.com')),
  'a stranger''s email finds nothing');
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.find_person_by_email('priya@example.com')),
  'a typed name in someone else''s group finds nothing');
SELECT tests.check(
  (SELECT name FROM public.find_person_by_email('oscar@example.com')) = 'Oscar',
  'you can find yourself');

SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  (SELECT name FROM public.find_person_by_email('OLIVIA@example.com ')) = 'Olivia',
  'a group mate''s email still finds them');
SELECT tests.check(
  (SELECT NOT is_claimed FROM public.find_person_by_email('priya@example.com')),
  'a typed name in your own group is still found');

SET ROLE anon;
SELECT set_config('request.jwt.claims', '{}', false);
DO $$ BEGIN
  PERFORM public.find_person_by_email('olivia@example.com');
  PERFORM tests.check(false, 'signed-out callers can''t use the lookup');
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM tests.check(true, 'signed-out callers can''t use the lookup');
END $$;
SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  (SELECT email IS NULL FROM public.create_unclaimed_person('Os', 'oscar@example.com')),
  'a typed name with a used email is made, without the email');
SELECT tests.check(
  (SELECT email IS NULL FROM public.create_unclaimed_person('New friend', 'new@example.com')),
  'a typed name with an unused email looks the same');
RESET ROLE;

-- The app's way for a stranger: a new name with their email, and an
-- email-only link for that name. Oscar (signed up) takes it over.
INSERT INTO public.people (id, name, avatar_url, is_claimed, source, email) VALUES
  ('00000000-0000-0000-0000-0000000000b3', 'Ozzy', '', false, 'manual', NULL);
INSERT INTO public.group_members (group_id, person_id) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b3');
INSERT INTO public.group_invites (id, group_id, invite_token, invited_by, for_person_id, max_uses) VALUES
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'seat-for-ozzy',
   '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b3', 1);
INSERT INTO public.email_invites (group_id, group_invite_id, email, invited_by) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d2', 'oscar@example.com',
   '00000000-0000-0000-0000-0000000000a1');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  (public.join_group('seat-for-ozzy') ->> 'success')::boolean IS NOT TRUE,
  'someone else can''t use the emailed name link');
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  (public.join_group('seat-for-ozzy') ->> 'success')::boolean,
  'the emailed person takes over the name, already signed up or not');
RESET ROLE;
SELECT tests.check(
  EXISTS (SELECT 1 FROM public.group_members WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
          AND person_id = '00000000-0000-0000-0000-0000000000a3')
  AND NOT EXISTS (SELECT 1 FROM public.group_members WHERE person_id = '00000000-0000-0000-0000-0000000000b3'),
  'no duplicate person is left behind');
ROLLBACK;
