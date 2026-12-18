-- UNDO SCRIPT. Running this reverses the migration of the same name and
-- reopens what it fixed. See docs/rollback-runbook.md before using it.
-- Revert for migration no_profile_delete (audit item 4). Live state on Dec 16 before the change.
DROP TRIGGER IF EXISTS group_members_block_unsettled_removal ON public.group_members;
DROP FUNCTION IF EXISTS app_private.block_unsettled_member_removal();
DROP FUNCTION IF EXISTS app_private.member_has_balance(uuid, uuid);
GRANT TRUNCATE ON public.group_members TO authenticated;
GRANT DELETE, TRUNCATE ON public.people TO authenticated;
CREATE POLICY "Users can delete their people" ON public.people AS PERMISSIVE FOR DELETE TO public
  USING ((clerk_user_id = app_private.requesting_user_id()));
