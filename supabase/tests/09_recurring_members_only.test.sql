-- Audit item 5: someone who left a group can't start or stop its recurring expenses.
BEGIN;
SELECT tests.seed();

CREATE OR REPLACE FUNCTION tests.blocked(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN insufficient_privilege THEN
  RETURN true;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- Mia adds rent for herself and Olivia, and a wifi bill that Olivia paid for Olivia and Priya.
-- The wifi bill names only people who stay in the group, so repeating it would still save.
SELECT tests.login('user_mia', 'mia@example.com');
INSERT INTO public.transactions (id, group_id, description, amount, paid_by_id, date, tag, split_mode, split_participants)
VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Rent', 200,
   '00000000-0000-0000-0000-0000000000a2', current_date - 3, 'Housing', 'equal',
   '[{"personId":"00000000-0000-0000-0000-0000000000a1"},{"personId":"00000000-0000-0000-0000-0000000000a2"}]'),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000c1', 'Wifi', 100,
   '00000000-0000-0000-0000-0000000000a1', current_date - 3, 'Utilities', 'equal',
   '[{"personId":"00000000-0000-0000-0000-0000000000a1"},{"personId":"00000000-0000-0000-0000-0000000000b1"}]');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(NOT tests.blocked(
  'SELECT public.start_recurring_expense(''00000000-0000-0000-0000-0000000000d1'', ''monthly'')'),
  'a current member can still repeat their own expense');

-- Mia leaves the group.
RESET ROLE;
DELETE FROM public.group_members
WHERE group_id = '00000000-0000-0000-0000-0000000000c1'
  AND person_id = '00000000-0000-0000-0000-0000000000a2';

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT tests.check(tests.blocked(
  'SELECT public.start_recurring_expense(''00000000-0000-0000-0000-0000000000d2'', ''weekly'')'),
  'a former member can''t repeat an expense they added');
SELECT tests.check(tests.blocked(
  'SELECT public.stop_recurring_expense((SELECT recurring_id FROM public.transactions
     WHERE id = ''00000000-0000-0000-0000-0000000000d1''))'),
  'a former member can''t stop a series they set up');

RESET ROLE;
SELECT tests.check(
  (SELECT active FROM public.recurring_expenses r
   JOIN public.transactions t ON t.recurring_id = r.id
   WHERE t.id = '00000000-0000-0000-0000-0000000000d1'),
  'the series is still running');
SELECT tests.check(
  (SELECT recurring_id FROM public.transactions WHERE id = '00000000-0000-0000-0000-0000000000d2') IS NULL,
  'no series was started for the second expense');

SET ROLE authenticated;
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(NOT tests.blocked(
  'SELECT public.stop_recurring_expense((SELECT recurring_id FROM public.transactions
     WHERE id = ''00000000-0000-0000-0000-0000000000d1''))'),
  'the owner can still stop the series');

ROLLBACK;
