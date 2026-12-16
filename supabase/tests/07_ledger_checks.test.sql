-- Rule 9: every expense adds up, with real numbers.
BEGIN;
SELECT tests.seed();

-- tests.refused(sql) runs one insert as the signed-in member and says whether it was refused.
CREATE OR REPLACE FUNCTION tests.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN check_violation OR invalid_text_representation OR data_exception THEN
  RETURN true;
END $$;
-- An expense in Goa paid by Mia, with the split and payers given.
CREATE OR REPLACE FUNCTION tests.add(p_amount text, p_mode text, p_split text, p_payers text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag, split_mode, split_participants, payers, created_by)
     VALUES (%L, %L, %L::numeric, %L, current_date, %L, %L, %L::jsonb, %L::jsonb, %L)',
    '00000000-0000-0000-0000-0000000000c1', 'Lunch', p_amount, '00000000-0000-0000-0000-0000000000a2',
    'Food', p_mode, p_split, p_payers, '00000000-0000-0000-0000-0000000000a2');
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');

-- Ordinary expenses still save.
SELECT tests.check(NOT tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1"},{"personId":"00000000-0000-0000-0000-0000000000a2"}]')),
  'an equal split with no values saves');
SELECT tests.check(NOT tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":1},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1}]')),
  'an equal split with values saves');
SELECT tests.check(NOT tests.refused(tests.add('300', 'unequal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":100},{"personId":"00000000-0000-0000-0000-0000000000a2","value":200}]',
  '[{"personId":"00000000-0000-0000-0000-0000000000a2","amount":300}]')),
  'an unequal split that adds up saves');
SELECT tests.check(NOT tests.refused(tests.add('300', 'shares',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":2},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1.5}]')),
  'a shares split saves');
SELECT tests.check(NOT tests.refused(tests.add('300', 'percentage',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":40},{"personId":"00000000-0000-0000-0000-0000000000a2","value":60}]')),
  'a percentage split saves');

-- Missing numbers no longer switch the totals check off.
SELECT tests.check(tests.refused(tests.add('300', 'unequal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":10},{"personId":"00000000-0000-0000-0000-0000000000a2"}]')),
  'an unequal split with a missing value is refused');
SELECT tests.check(tests.refused(tests.add('300', 'shares',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":1},{"personId":"00000000-0000-0000-0000-0000000000a2"}]')),
  'a shares split with a missing weight is refused');
SELECT tests.check(tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1"}]',
  '[{"personId":"00000000-0000-0000-0000-0000000000a2"}]')),
  'a payer with no amount is refused');
SELECT tests.check(tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1"}]',
  '[{"personId":"00000000-0000-0000-0000-0000000000a2","amount":10}]')),
  'payers that don''t add up are still refused');

-- Text, NaN and huge weights are refused.
SELECT tests.check(tests.refused(tests.add('300', 'shares',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":"NaN"},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1}]')),
  'a NaN share weight is refused');
SELECT tests.check(tests.refused(tests.add('300', 'shares',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":"2"},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1}]')),
  'a share weight written as text is refused');
SELECT tests.check(tests.refused(tests.add('300', 'shares',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":1e21},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1}]')),
  'a share weight of 1e21 is refused');
SELECT tests.check(tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":"x"}]')),
  'an equal split with a text value is refused');
SELECT tests.check(tests.refused(tests.add('300', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1"}]',
  '[{"personId":"00000000-0000-0000-0000-0000000000a2","amount":"300"}]')),
  'a payer amount written as text is refused');
SELECT tests.check(tests.refused(tests.add('NaN', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1"}]')),
  'a NaN amount is refused');

-- A member can't break the group's currency.
SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(tests.refused(
  $q$UPDATE public.groups SET currency = 'ABCD' WHERE id = '00000000-0000-0000-0000-0000000000c1'$q$),
  'the owner can''t set a currency like ABCD');
SELECT tests.check(NOT tests.refused(
  $q$UPDATE public.groups SET currency = 'EUR' WHERE id = '00000000-0000-0000-0000-0000000000c1'$q$),
  'the owner can still change to a real currency');
RESET ROLE;

ROLLBACK;
