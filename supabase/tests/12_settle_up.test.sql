-- Launch checklist Phase 3: settle-up records a payment only against the
-- balances the person saw, once, between current members.
BEGIN;
SELECT tests.seed();

CREATE OR REPLACE FUNCTION tests.fails(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN others THEN
  RETURN true;
END $$;
-- Balance in paise for one person in Goa, read the way settle_up reads it.
CREATE OR REPLACE FUNCTION tests.bal(p_person uuid) RETURNS bigint
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT b.balance_minor FROM app_private.group_balances_minor('00000000-0000-0000-0000-0000000000c1') b
                   WHERE b.person_id = p_person::text), 0);
$$;
-- A settlement in Goa from payer to receiver, with the balances the caller saw.
CREATE OR REPLACE FUNCTION tests.settle(p_id uuid, p_payer uuid, p_receiver uuid, p_minor bigint,
    p_payer_seen bigint, p_receiver_seen bigint, p_group uuid DEFAULT '00000000-0000-0000-0000-0000000000c1')
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT count(*) FROM public.settle_up(%L, %L, %L, %L, %s, %s, %s, %L, %L)',
    p_id, p_group, p_payer, p_receiver, p_minor, p_payer_seen, p_receiver_seen, '2026-12-18', 'Settle up');
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');

-- Mia pays 300 for lunch, split equally between Olivia, Mia and Priya.
INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag, split_mode, split_participants, created_by)
VALUES ('00000000-0000-0000-0000-0000000000c1', 'Lunch', 300, '00000000-0000-0000-0000-0000000000a2', current_date, 'Food', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a1","value":1},{"personId":"00000000-0000-0000-0000-0000000000a2","value":1},{"personId":"00000000-0000-0000-0000-0000000000b1","value":1}]',
  '00000000-0000-0000-0000-0000000000a2');

CREATE TEMP TABLE seen AS SELECT
  tests.bal('00000000-0000-0000-0000-0000000000a1') AS olivia,
  tests.bal('00000000-0000-0000-0000-0000000000a2') AS mia,
  tests.bal('00000000-0000-0000-0000-0000000000b1') AS priya;
SELECT tests.check((SELECT olivia + mia + priya = 0 AND abs(olivia) = 10000 AND abs(mia) = 20000 FROM seen),
  'the lunch leaves Mia owed 200 and Olivia owing 100');

-- Refused before anything is written.
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', 10000, 0, 0)),
  'a settlement to yourself is refused');
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 0,
    (SELECT olivia FROM seen), (SELECT mia FROM seen))),
  'a settlement of zero is refused');
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a3', 10000,
    (SELECT olivia FROM seen), 0)),
  'a settlement with someone outside the group is refused');
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 10000,
    (SELECT olivia FROM seen) + 1, (SELECT mia FROM seen))),
  'a settlement against balances that have changed since they were read is refused');
SELECT tests.check((SELECT count(*) FROM public.transactions WHERE type = 'settlement') = 0,
  'nothing was recorded by the refused settlements');

-- Olivia pays Mia her 100.
SELECT tests.check(NOT tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 10000,
    (SELECT olivia FROM seen), (SELECT mia FROM seen))),
  'a settlement against the current balances is recorded');
SELECT tests.check(tests.bal('00000000-0000-0000-0000-0000000000a1') = 0,
  'Olivia owes nothing after paying');
SELECT tests.check(tests.bal('00000000-0000-0000-0000-0000000000a2') = (SELECT mia FROM seen) / 2,
  'Mia is now owed only Priya''s 100');
SELECT tests.check(tests.bal('00000000-0000-0000-0000-0000000000b1') = (SELECT priya FROM seen),
  'Priya''s balance is untouched');

-- Sending the same settlement again (a retry after a lost connection) records it once.
SELECT tests.check(NOT tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 10000,
    (SELECT olivia FROM seen), (SELECT mia FROM seen))),
  'retrying the same settlement succeeds');
SELECT tests.check((SELECT count(*) FROM public.transactions WHERE type = 'settlement') = 1,
  'the retry does not record a second payment');
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e001',
    '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', 5000,
    (SELECT olivia FROM seen), (SELECT mia FROM seen))),
  'reusing a settlement id for a different amount is refused');

-- Oscar is not in Goa and can't record settlements there.
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(tests.fails(tests.settle('00000000-0000-0000-0000-00000000e002',
    '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 10000,
    (SELECT priya FROM seen), (SELECT mia FROM seen) / 2)),
  'someone outside the group can''t record a settlement in it');

ROLLBACK;
