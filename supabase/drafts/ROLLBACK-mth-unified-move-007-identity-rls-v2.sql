-- =============================================================================
-- ROLLBACK-mth-unified-move-007-identity-rls-v2.sql
-- Legacy undo script named by mth-unified-move-007-identity-rls-v2-NOT-APPLIED.sql.
-- STATUS: NOT APPLIED. Do not execute against production or any shared database.
--
-- HARD GUARD: this script aborts when any consumer_identity_links,
-- consumed_assertions, consumer_identity_tombstones, or
-- consumer_identity_tombstone_assertions row exists, including revoked links
-- and account-deletion tombstones. Do not remove the DO block.
-- Do not change consumer_identity_links(move_user_id) from ON DELETE RESTRICT
-- to ON DELETE CASCADE. A tombstone is not live link state that this script may
-- discard. Application counterpart: assertIdentityUndoAllowed in
-- lib/save-my-move/identity-undo-guard.ts.
--
-- The DROP statements below are intentionally commented. A partial run must not
-- drop identity tables. Uncommenting them is outside this guard and is refused
-- while any counted row exists because the DO block runs first.
-- =============================================================================

-- Runtime check. This is the first executable statement.
DO $identity_undo_guard$
DECLARE
  v_live bigint := 0;
  v_count bigint;
  v_rel text;
BEGIN
  FOREACH v_rel IN ARRAY ARRAY[
    'public.consumer_identity_links',
    'public.consumed_assertions',
    'public.consumer_identity_tombstones',
    'public.consumer_identity_tombstone_assertions'
  ]
  LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM %s', v_rel) INTO v_count;
      v_live := v_live + coalesce(v_count, 0);
    EXCEPTION
      WHEN undefined_table THEN
        NULL;
    END;
  END LOOP;
  IF v_live > 0 THEN
    RAISE EXCEPTION 'identity_undo_aborted: live linked or revoked rows exist';
  END IF;
END
$identity_undo_guard$;

-- DROP TABLE IF EXISTS public.consumer_identity_tombstone_assertions;
-- DROP TABLE IF EXISTS public.consumed_assertions;
-- DROP TABLE IF EXISTS public.consumer_identity_tombstones;
-- DROP TABLE IF EXISTS public.consumer_identity_links;
-- DROP TABLE IF EXISTS public.mth_provision_leases;
