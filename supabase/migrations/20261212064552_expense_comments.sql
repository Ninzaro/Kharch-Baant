-- Comments on an expense: a short back-and-forth under each one.
-- The group and the author are filled in by the database, so a client cannot
-- post into another group or under someone else's name.

CREATE TABLE IF NOT EXISTS public.expense_comments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  group_id       uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  author_id      uuid REFERENCES public.people(id) ON DELETE SET NULL,
  body           text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS expense_comments_tx_idx
  ON public.expense_comments (transaction_id, created_at);

CREATE OR REPLACE FUNCTION app_private.fill_expense_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  SELECT t.group_id INTO NEW.group_id
  FROM public.transactions t
  WHERE t.id = NEW.transaction_id;

  IF NEW.group_id IS NULL THEN
    RAISE EXCEPTION 'This expense is no longer available.' USING ERRCODE = '23503';
  END IF;

  SELECT p.id INTO NEW.author_id
  FROM public.people p
  WHERE p.clerk_user_id = app_private.requesting_user_id()
  LIMIT 1;

  IF NEW.author_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to comment.' USING ERRCODE = '42501';
  END IF;

  NEW.body := btrim(NEW.body);
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION app_private.fill_expense_comment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS expense_comments_fill ON public.expense_comments;
CREATE TRIGGER expense_comments_fill
  BEFORE INSERT ON public.expense_comments
  FOR EACH ROW EXECUTE FUNCTION app_private.fill_expense_comment();

ALTER TABLE public.expense_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Group members can read comments" ON public.expense_comments;
CREATE POLICY "Group members can read comments" ON public.expense_comments
  FOR SELECT USING (
    app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id)
  );

DROP POLICY IF EXISTS "Group members can comment" ON public.expense_comments;
CREATE POLICY "Group members can comment" ON public.expense_comments
  FOR INSERT WITH CHECK (
    (app_private.i_created_group(group_id) OR app_private.i_am_member_of(group_id))
    AND app_private.i_am_person(author_id)
  );

DROP POLICY IF EXISTS "Authors and group owners can delete comments" ON public.expense_comments;
CREATE POLICY "Authors and group owners can delete comments" ON public.expense_comments
  FOR DELETE USING (
    app_private.i_am_person(author_id) OR app_private.i_created_group(group_id)
  );

REVOKE ALL ON public.expense_comments FROM anon;
REVOKE UPDATE ON public.expense_comments FROM authenticated;
GRANT SELECT, INSERT, DELETE ON public.expense_comments TO authenticated;
