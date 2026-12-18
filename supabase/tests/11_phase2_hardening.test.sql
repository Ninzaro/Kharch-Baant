-- Launch checklist Phase 2: fixed search paths, people column limits, and
-- limits on creating groups and email lookups.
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

-- Search paths are fixed on the older helpers.
SELECT tests.check(NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('update_updated_at_column','people_normalize_email','requesting_user_id',
        'i_am_member_of','i_created_group','i_can_see_person','i_am_person','i_own_person',
        'person_is_unclaimed')
      AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')),
  'older helper functions have a fixed search path');

-- People columns: only name, photo and email are editable.
SELECT tests.check(has_column_privilege('authenticated', 'public.people', 'avatar_url', 'UPDATE'),
  'signed-in users can update their photo');
SELECT tests.check(NOT has_column_privilege('authenticated', 'public.people', 'is_claimed', 'UPDATE'),
  'signed-in users can''t change claimed status');
SELECT tests.check(NOT has_column_privilege('authenticated', 'public.people', 'clerk_user_id', 'UPDATE'),
  'signed-in users can''t change their sign-in id');
SELECT tests.check(NOT has_column_privilege('authenticated', 'public.people', 'source', 'UPDATE'),
  'signed-in users can''t change where a person came from');

SET ROLE authenticated;
SELECT tests.login('user_mia', 'mia@example.com');

UPDATE public.people SET avatar_url = 'https://example.com/mia.png'
WHERE id = '00000000-0000-0000-0000-0000000000a2';
SELECT tests.check((SELECT avatar_url FROM public.people WHERE id = '00000000-0000-0000-0000-0000000000a2')
    = 'https://example.com/mia.png',
  'Mia can still change her photo');
SELECT tests.check(tests.fails($q$UPDATE public.people SET is_claimed = false
    WHERE id = '00000000-0000-0000-0000-0000000000a2'$q$),
  'Mia can''t mark herself unclaimed');
SELECT tests.check(tests.fails($q$UPDATE public.people SET source = 'deleted'
    WHERE id = '00000000-0000-0000-0000-0000000000a2'$q$),
  'Mia can''t change her source');

-- Group creation: 20 an hour, then refused.
SELECT count(*) FROM generate_series(1, 20) g, LATERAL public.create_my_group('Trip ' || g, 'INR', 'other');
SELECT tests.check(tests.fails($q$SELECT public.create_my_group('One too many', 'INR', 'other')$q$),
  'the 21st group in an hour is refused');

-- Email lookups: 60 an hour, then refused.
SELECT tests.check((SELECT id FROM public.find_person_by_email('olivia@example.com'))
    = '00000000-0000-0000-0000-0000000000a1',
  'Mia can still find Olivia by email');
SELECT count(*) FROM generate_series(1, 59) g, LATERAL public.find_person_by_email('nobody' || g || '@example.com');
SELECT tests.check(tests.fails($q$SELECT * FROM public.find_person_by_email('olivia@example.com')$q$),
  'the 61st email lookup in an hour is refused');

-- Another user still has their own allowance.
SELECT tests.login('user_oscar', 'oscar@example.com');
SELECT tests.check((SELECT count(*) FROM public.create_my_group('Oscar trip', 'INR', 'other')) = 1,
  'Oscar can still create a group');

RESET ROLE;
ROLLBACK;
