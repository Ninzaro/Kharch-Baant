-- Audit item 6: smaller fixes (recurring copy authors, payment sources, placeholders,
-- account deletion and email invites, ai_item_cache, TRUNCATE).
BEGIN;
SELECT tests.seed();

CREATE OR REPLACE FUNCTION tests.fails(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN false;
EXCEPTION WHEN others THEN
  RETURN true;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tests TO authenticated;

-- Oscar joins Goa as an ordinary member.
INSERT INTO public.group_members (group_id, person_id)
VALUES ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a3');

INSERT INTO public.payment_sources (id, name, type, user_id, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000e2', 'Mia card', 'Credit Card', 'user_mia', 'user_mia'),
  ('00000000-0000-0000-0000-0000000000e3', 'Oscar UPI', 'UPI', 'user_oscar', 'user_oscar');

-- TRUNCATE and ai_item_cache
SELECT tests.check(NOT has_table_privilege('authenticated', 'public.transactions', 'TRUNCATE'),
  'signed-in users can''t truncate transactions');
SELECT tests.check(NOT has_table_privilege('authenticated', 'public.recurring_expenses', 'TRUNCATE'),
  'signed-in users can''t truncate recurring expenses');
SELECT tests.check(NOT has_table_privilege('authenticated', 'public.ai_item_cache', 'INSERT'),
  'signed-in users can''t write to the unused AI cache');

-- Mia sets up monthly rent paid with her card, starting two months ago.
SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
INSERT INTO public.transactions (id, group_id, description, amount, paid_by_id, date, tag,
  payment_source_id, split_mode, split_participants)
VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'Rent', 300,
  '00000000-0000-0000-0000-0000000000a2', current_date - 70, 'Housing',
  '00000000-0000-0000-0000-0000000000e2', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a2"},{"personId":"00000000-0000-0000-0000-0000000000a3"}]');
SELECT public.start_recurring_expense('00000000-0000-0000-0000-0000000000d1', 'monthly');

-- Oscar opens the group, which posts the due copies.
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(public.post_due_recurring_expenses('00000000-0000-0000-0000-0000000000c1') > 0,
  'opening the group posts the due rent');

RESET ROLE;
SELECT tests.check(NOT EXISTS (
    SELECT 1 FROM public.transactions
    WHERE recurring_id IS NOT NULL AND id <> '00000000-0000-0000-0000-0000000000d1'
      AND created_by IS DISTINCT FROM '00000000-0000-0000-0000-0000000000a2'),
  'every posted copy is authored by Mia, who set up the series');
SELECT tests.check(current_setting('kharch.recurring_post', true) IS NULL
    OR current_setting('kharch.recurring_post', true) = '',
  'the posting flag is cleared afterwards');

SET ROLE authenticated;
SELECT tests.login('user_oscar', 'oscar@example.com');
WITH u AS (
  UPDATE public.transactions SET amount = 1
  WHERE recurring_id IS NOT NULL AND id <> '00000000-0000-0000-0000-0000000000d1'
  RETURNING 1)
SELECT tests.check((SELECT count(*) FROM u) = 0, 'Oscar can''t change Mia''s rent copies');
WITH d AS (
  DELETE FROM public.transactions
  WHERE recurring_id IS NOT NULL AND id <> '00000000-0000-0000-0000-0000000000d1'
  RETURNING 1)
SELECT tests.check((SELECT count(*) FROM d) = 0, 'Oscar can''t delete Mia''s rent copies');

-- Oscar can't fake the author by sending a recurring id himself.
INSERT INTO public.transactions (id, group_id, description, amount, paid_by_id, date, tag,
  split_mode, split_participants, created_by, recurring_id)
VALUES ('00000000-0000-0000-0000-0000000000d5', '00000000-0000-0000-0000-0000000000c1', 'Fake', 50,
  '00000000-0000-0000-0000-0000000000a3', current_date, 'Other', 'equal',
  '[{"personId":"00000000-0000-0000-0000-0000000000a3"}]',
  '00000000-0000-0000-0000-0000000000a2',
  (SELECT recurring_id FROM public.transactions WHERE id = '00000000-0000-0000-0000-0000000000d1'));
RESET ROLE;
SELECT tests.check((SELECT created_by FROM public.transactions WHERE id = '00000000-0000-0000-0000-0000000000d5')
    = '00000000-0000-0000-0000-0000000000a3',
  'a direct insert is still authored by whoever sends it');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
WITH u AS (
  UPDATE public.transactions SET description = 'Rent (Dec)'
  WHERE recurring_id IS NOT NULL AND id NOT IN ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d5')
  RETURNING 1)
SELECT tests.check((SELECT count(*) FROM u) > 0, 'Mia can still edit copies of her own series');

-- Payment sources
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(tests.fails($q$
  INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag,
    payment_source_id, split_mode, split_participants)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'Taxi', 40, '00000000-0000-0000-0000-0000000000a3',
    current_date, 'Transport', '00000000-0000-0000-0000-0000000000e2', 'equal',
    '[{"personId":"00000000-0000-0000-0000-0000000000a3"}]')$q$),
  'Oscar can''t put Mia''s card on his own expense');
SELECT tests.check(NOT tests.fails($q$
  INSERT INTO public.transactions (group_id, description, amount, paid_by_id, date, tag,
    payment_source_id, split_mode, split_participants)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'Taxi', 40, '00000000-0000-0000-0000-0000000000a3',
    current_date, 'Transport', '00000000-0000-0000-0000-0000000000e3', 'equal',
    '[{"personId":"00000000-0000-0000-0000-0000000000a3"}]')$q$),
  'Oscar can use his own UPI');
SELECT tests.check(tests.fails($q$
  UPDATE public.transactions SET payment_source_id = '00000000-0000-0000-0000-0000000000e2'
  WHERE id = '00000000-0000-0000-0000-0000000000d5'$q$),
  'Oscar can''t switch his expense to Mia''s card');

SELECT tests.login('user_olivia', 'olivia@example.com');
SELECT tests.check(NOT tests.fails($q$
  UPDATE public.transactions SET description = 'Rent (Oct)'
  WHERE id = '00000000-0000-0000-0000-0000000000d1'$q$),
  'the owner can still edit Mia''s expense that uses Mia''s card');

-- Placeholders
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check(tests.fails($q$SELECT public.create_unclaimed_person(repeat('x', 81))$q$),
  'a placeholder name over 80 characters is refused');
SELECT tests.check(
  (SELECT avatar_url FROM public.create_unclaimed_person('Ravi', NULL, 'https://tracker.example/p.gif')) = '',
  'a placeholder never keeps a picture address');
SELECT tests.check(tests.fails($q$
  SELECT count(*) FROM generate_series(1, 60) g, LATERAL public.create_unclaimed_person('P' || g)$q$),
  'one account can''t add more than 50 placeholders an hour');

-- Account deletion clears the address from email invites.
RESET ROLE;
INSERT INTO public.email_invites (group_id, group_invite_id, email, invited_by, status, accepted_by)
SELECT '00000000-0000-0000-0000-0000000000c1', gi.id, 'mia@example.com',
       '00000000-0000-0000-0000-0000000000a1', 'accepted', '00000000-0000-0000-0000-0000000000a2'
FROM public.group_invites gi WHERE gi.invite_token = 'open-link-olivia';
INSERT INTO public.email_invites (group_id, group_invite_id, email, invited_by, status)
SELECT '00000000-0000-0000-0000-0000000000c1', gi.id, 'Mia@Example.com',
       '00000000-0000-0000-0000-0000000000a1', 'pending'
FROM public.group_invites gi WHERE gi.invite_token = 'open-link-olivia';
INSERT INTO public.email_invites (group_id, group_invite_id, email, invited_by, status)
SELECT '00000000-0000-0000-0000-0000000000c1', gi.id, 'someone@example.com',
       '00000000-0000-0000-0000-0000000000a1', 'pending'
FROM public.group_invites gi WHERE gi.invite_token = 'open-link-olivia';

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');
SELECT public.anonymize_my_account();
RESET ROLE;
SELECT tests.check(NOT EXISTS (SELECT 1 FROM public.email_invites WHERE lower(email) = 'mia@example.com'),
  'a deleted account''s address is gone from email invites');
SELECT tests.check(EXISTS (SELECT 1 FROM public.email_invites
    WHERE accepted_by = '00000000-0000-0000-0000-0000000000a2' AND email = ''),
  'the accepted invite stays, without the address');
SELECT tests.check(EXISTS (SELECT 1 FROM public.email_invites WHERE email = 'someone@example.com'),
  'other people''s invites are untouched');

ROLLBACK;
