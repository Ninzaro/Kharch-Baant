-- Rule 3: picking a name from the group link waits for the owner, and the
-- joiner learns the answer either way.
BEGIN;
SELECT tests.seed();
SET ROLE authenticated;

SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(
  (public.join_group('open-link-olivia', '00000000-0000-0000-0000-0000000000b1') ->> 'pending')::boolean,
  'picking Priya makes a request');
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.group_members WHERE person_id = '00000000-0000-0000-0000-0000000000a3'),
  'Oscar is not in the group yet');
SELECT tests.check(
  public.my_join_requests() -> 0 ->> 'status' = 'pending',
  'Oscar sees his request as pending');

-- Old app versions take the same door.
SELECT tests.check(
  (public.accept_group_invite('open-link-olivia', '00000000-0000-0000-0000-0000000000b1') ->> 'pending')::boolean,
  'the old accept function also makes a request');

SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(
  public.decide_join_request((SELECT (public.my_join_requests() -> 0 ->> 'id')::uuid), true) IS NOT NULL,
  'call returns');
RESET ROLE;
SELECT tests.check(
  EXISTS (SELECT 1 FROM public.group_seat_claims WHERE claimant_person_id = '00000000-0000-0000-0000-0000000000a3'),
  'a member who isn''t the owner can''t approve');

SET ROLE authenticated;
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(
  jsonb_array_length(public.list_group_seat_claims('00000000-0000-0000-0000-0000000000c1')) = 1,
  'the owner sees one request');
SELECT tests.check(
  (public.decide_join_request(
     (public.list_group_seat_claims('00000000-0000-0000-0000-0000000000c1') -> 0 ->> 'id')::uuid, false)
   ->> 'declined')::boolean,
  'the owner declines');

SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(public.my_join_requests() -> 0 ->> 'status' = 'declined', 'Oscar sees the decline');
SELECT public.dismiss_join_request((public.my_join_requests() -> 0 ->> 'id')::uuid);
SELECT tests.check(jsonb_array_length(public.my_join_requests()) = 0, 'Oscar can clear it');

-- Ask again; this time the owner approves.
SELECT public.join_group('open-link-olivia', '00000000-0000-0000-0000-0000000000b1');
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(
  (public.approve_group_seat_claim(
     (public.list_group_seat_claims('00000000-0000-0000-0000-0000000000c1') -> 0 ->> 'id')::uuid)
   ->> 'success')::boolean,
  'the owner approves');
RESET ROLE;
SELECT tests.check(
  EXISTS (SELECT 1 FROM public.group_members WHERE person_id = '00000000-0000-0000-0000-0000000000a3')
  AND NOT EXISTS (SELECT 1 FROM public.people WHERE id = '00000000-0000-0000-0000-0000000000b1'),
  'Oscar joins in Priya''s place');
ROLLBACK;
