-- Rules 6 and 7: 7-day links, reset, approval switch, verified email only.
BEGIN;
SELECT tests.seed();
SELECT tests.check(
  (SELECT expires_at BETWEEN now() + interval '6 days 23 hours' AND now() + interval '7 days 1 hour'
   FROM public.group_invites WHERE invite_token = 'open-link-olivia'),
  'a new link lasts 7 days');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  NOT (public.reset_group_links('00000000-0000-0000-0000-0000000000c1') ->> 'success')::boolean,
  'a member can''t reset the links');
SELECT tests.check(
  NOT (public.set_group_join_approval('00000000-0000-0000-0000-0000000000c1', true) ->> 'success')::boolean,
  'a member can''t change the approval switch');

SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(
  (public.set_group_join_approval('00000000-0000-0000-0000-0000000000c1', true) ->> 'success')::boolean,
  'the owner turns on approval');
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  public.join_group('open-link-olivia') ->> 'reason' = 'approval',
  'with approval on, a plain join waits for the owner');

SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(
  (public.reset_group_links('00000000-0000-0000-0000-0000000000c1') ->> 'links_switched_off')::int = 1,
  'the owner resets the links');
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  public.join_group('open-link-olivia') ->> 'error' = 'Invite not found or expired',
  'a reset link no longer works');

-- Email-only link: the profile email can't be bent to match.
RESET ROLE;
INSERT INTO public.group_invites (id, group_id, invite_token, invited_by) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'email-link-for-sam',
   '00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.email_invites (group_id, group_invite_id, email, invited_by) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'sam@example.com',
   '00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
SELECT tests.login('user_oscar', 'oscar@example.com');
DO $$ BEGIN
  UPDATE public.people SET email = 'sam@example.com' WHERE clerk_user_id = 'user_oscar';
  PERFORM tests.check(false, 'the profile email can''t be changed to someone else''s');
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM tests.check(true, 'the profile email can''t be changed to someone else''s');
END $$;
SELECT tests.check(
  public.join_group('email-link-for-sam') ->> 'error' = 'This invite was sent to a different email',
  'an email link refuses other sign-ins');

SELECT tests.login('user_oscar', 'sam@example.com');
SELECT tests.check(
  (public.join_group('email-link-for-sam') ->> 'pending')::boolean,
  'the verified address gets through (and waits, since approval is on)');
ROLLBACK;
