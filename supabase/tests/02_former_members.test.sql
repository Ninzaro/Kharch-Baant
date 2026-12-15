-- Rule 4: a deleted account is a former member, never a name to pick.
BEGIN;
SELECT tests.seed();
SET ROLE authenticated;
SELECT tests.login('user_oscar', 'oscar@example.com');

SELECT tests.check(
  NOT (public.get_invite_preview('open-link-olivia') -> 'open_seats') @> '[{"name":"Deleted"}]'::jsonb
  AND (public.get_invite_preview('open-link-olivia') -> 'open_seats') @> '[{"name":"Priya"}]'::jsonb,
  'the join screen offers Priya but not the deleted account');

SELECT tests.check(
  public.join_group('open-link-olivia', '00000000-0000-0000-0000-0000000000b2') ->> 'error'
    = 'That member is no longer available to pick',
  'picking the deleted account is refused');

SELECT tests.login('user_olivia', 'olivia@example.com');
DO $$ BEGIN
  INSERT INTO public.group_invites (group_id, invite_token, invited_by, for_person_id)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'olivia-deleted-link',
          '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2');
  PERFORM tests.check(false, 'no name link for a deleted account');
EXCEPTION WHEN check_violation THEN
  PERFORM tests.check(true, 'no name link for a deleted account');
END $$;
ROLLBACK;
