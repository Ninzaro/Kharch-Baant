-- Rule 6: someone the owner removed can't walk back in through an old link.
BEGIN;
SELECT tests.seed();
SET ROLE authenticated;

SELECT tests.login('user_olivia', 'olivia@example.com');
DELETE FROM public.group_members
WHERE group_id = '00000000-0000-0000-0000-0000000000c1' AND person_id = '00000000-0000-0000-0000-0000000000a2';

SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  public.join_group('open-link-olivia') ->> 'reason' = 'removed',
  'a removed member only gets a request');
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.group_members WHERE person_id = '00000000-0000-0000-0000-0000000000a2'),
  'the removed member is still out');

SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(
  (public.list_group_seat_claims('00000000-0000-0000-0000-0000000000c1') -> 0 ->> 'was_removed')::boolean,
  'the owner sees that Mia was removed earlier');
SELECT public.decide_join_request(
  (public.list_group_seat_claims('00000000-0000-0000-0000-0000000000c1') -> 0 ->> 'id')::uuid, true);
RESET ROLE;
SELECT tests.check(
  EXISTS (SELECT 1 FROM public.group_members WHERE person_id = '00000000-0000-0000-0000-0000000000a2')
  AND NOT EXISTS (SELECT 1 FROM public.group_removals),
  'the owner''s yes lets Mia back in and clears the block');

-- A link made by someone who was removed stops working.
SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
INSERT INTO public.group_invites (group_id, invite_token, invited_by)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'mia-open-link', '00000000-0000-0000-0000-0000000000a2');
SELECT tests.login('user_olivia', 'olivia@example.com');
DELETE FROM public.group_members
WHERE group_id = '00000000-0000-0000-0000-0000000000c1' AND person_id = '00000000-0000-0000-0000-0000000000a2';
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  public.join_group('mia-open-link') ->> 'error' = 'Invite not found or expired',
  'a removed member''s link stops working');
SELECT tests.check(
  NOT (public.get_invite_preview('mia-open-link') ->> 'is_valid')::boolean,
  'and its preview says so');
ROLLBACK;

-- Leaving on your own doesn't block coming back.
BEGIN;
SELECT tests.seed();
SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT public.leave_group('00000000-0000-0000-0000-0000000000c1');
SELECT tests.check(
  public.join_group('open-link-olivia') ->> 'group_id' IS NOT NULL
  AND (public.join_group('open-link-olivia') ->> 'already_member')::boolean,
  'someone who left can rejoin');
ROLLBACK;
