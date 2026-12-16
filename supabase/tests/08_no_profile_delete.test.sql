-- Audit item 4: nobody can delete their profile, or be removed, to escape a debt.
BEGIN;
SELECT tests.seed();

-- tests.blocked(sql) runs one statement as the signed-in member and says whether it was refused.
CREATE OR REPLACE FUNCTION tests.blocked(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege OR check_violation OR raise_exception THEN
  RETURN true;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- Mia owes Olivia 150: Olivia paid 300 for the two of them.
SELECT tests.login('user_olivia', 'olivia@example.com');
INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag, split_mode, split_participants, created_by)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'Dinner', 300, '00000000-0000-0000-0000-0000000000a1',
        current_date, 'Food', 'equal',
        '[{"personId":"00000000-0000-0000-0000-0000000000a1"},{"personId":"00000000-0000-0000-0000-0000000000a2"}]',
        '00000000-0000-0000-0000-0000000000a1');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');

SELECT tests.check(tests.blocked(
  'DELETE FROM public.people WHERE id = ''00000000-0000-0000-0000-0000000000a2'''),
  'a member can''t delete their own profile');
SELECT tests.check(tests.blocked('TRUNCATE public.people CASCADE'),
  'a member can''t empty the profiles table');
SELECT tests.check(tests.blocked('TRUNCATE public.group_members'),
  'a member can''t empty the memberships table');
SELECT tests.check(tests.blocked(
  'SELECT public.leave_group(''00000000-0000-0000-0000-0000000000c1'')'),
  'a member who owes money still can''t leave');

RESET ROLE;
SELECT tests.check(
  (SELECT count(*) FROM public.people WHERE id = '00000000-0000-0000-0000-0000000000a2') = 1
  AND (SELECT count(*) FROM public.group_members
       WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
         AND person_id = '00000000-0000-0000-0000-0000000000a2') = 1,
  'Mia''s profile and membership are still there');

SET ROLE authenticated;
SELECT tests.login('user_olivia', 'olivia@example.com');

SELECT tests.check(tests.blocked(
  'DELETE FROM public.group_members WHERE group_id = ''00000000-0000-0000-0000-0000000000c1''
     AND person_id = ''00000000-0000-0000-0000-0000000000a2'''),
  'the owner can''t remove a member who still owes money');
SELECT tests.check(NOT tests.blocked(
  'DELETE FROM public.group_members WHERE group_id = ''00000000-0000-0000-0000-0000000000c1''
     AND person_id = ''00000000-0000-0000-0000-0000000000b1'''),
  'the owner can still remove a settled member');

RESET ROLE;
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.group_members
              WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
                AND person_id = '00000000-0000-0000-0000-0000000000b1'),
  'the settled member was removed');

-- Account deletion still works and keeps the debt on record.
SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check((public.anonymize_my_account()->>'success')::boolean,
  'a member can still delete their account the supported way');
RESET ROLE;
SELECT tests.check(
  (SELECT source FROM public.people WHERE id = '00000000-0000-0000-0000-0000000000a2') = 'deleted'
  AND EXISTS (SELECT 1 FROM public.group_members
              WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
                AND person_id = '00000000-0000-0000-0000-0000000000a2'),
  'the deleted account keeps its seat and balance in the group');

-- Once settled, removing works again.
SELECT tests.login('user_olivia', 'olivia@example.com');
INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag, split_mode, split_participants, created_by)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'Settle up', 150, '00000000-0000-0000-0000-0000000000a2',
        current_date, 'Other', 'unequal',
        '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":150}]',
        '00000000-0000-0000-0000-0000000000a1');
SET ROLE authenticated;
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(NOT tests.blocked(
  'DELETE FROM public.group_members WHERE group_id = ''00000000-0000-0000-0000-0000000000c1''
     AND person_id = ''00000000-0000-0000-0000-0000000000a2'''),
  'the owner can remove a member once they''ve settled');

-- Deleting a whole group still removes its memberships.
RESET ROLE;
INSERT INTO public.groups (id, name, group_type, created_by, currency) VALUES
  ('00000000-0000-0000-0000-0000000000c2', 'Trek', 'other', '00000000-0000-0000-0000-0000000000a1', 'INR');
INSERT INTO public.group_members (group_id, person_id) VALUES
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a3');
SET ROLE authenticated;
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(NOT tests.blocked(
  'SELECT public.delete_group(''00000000-0000-0000-0000-0000000000c2'')'),
  'the owner can still delete a settled group');
RESET ROLE;
SELECT tests.check(
  NOT EXISTS (SELECT 1 FROM public.group_members WHERE group_id = '00000000-0000-0000-0000-0000000000c2'),
  'its memberships went with it');

ROLLBACK;
