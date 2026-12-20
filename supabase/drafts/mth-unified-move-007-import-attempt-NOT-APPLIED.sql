-- NOT APPLIED.
-- Do not move this file into supabase/migrations.
-- Do not run it.
-- R-AGGREGATE=HOLD.
-- The four unique indexes below are commented out.
-- Do not enable them until a separate authorization records a duplicate count of 0.
-- Do not run the duplicate-count SELECT in this file.
-- Adding import_attempt_id is included as a gated draft only. It is not applied.
-- This draft does not delete inventory or comparison rows.

-- GATED. R-AGGREGATE=HOLD. Do not execute.
-- alter table public.saved_inventories
--   add column if not exists import_attempt_id uuid;
-- alter table public.saved_comparisons
--   add column if not exists import_attempt_id uuid;

-- GATED. R-AGGREGATE=HOLD. Do not execute these unique indexes.
-- create unique index if not exists saved_inventories_import_attempt_name_uidx
--   on public.saved_inventories (user_id, name)
--   where name like 'Imported from this device (attempt:%';
-- create unique index if not exists saved_comparisons_import_attempt_name_uidx
--   on public.saved_comparisons (user_id, name)
--   where name like 'Imported comparison (attempt:%';
-- create unique index if not exists saved_inventories_import_attempt_id_uidx
--   on public.saved_inventories (user_id, import_attempt_id)
--   where import_attempt_id is not null;
-- create unique index if not exists saved_comparisons_import_attempt_id_uidx
--   on public.saved_comparisons (user_id, import_attempt_id)
--   where import_attempt_id is not null;

-- The duplicate-count query stays omitted. R-AGGREGATE=HOLD.

-- ROLLBACK. NOT APPLIED. Use only if a later authorization applied the gated statements.
-- drop index if exists public.saved_comparisons_import_attempt_id_uidx;
-- drop index if exists public.saved_inventories_import_attempt_id_uidx;
-- drop index if exists public.saved_comparisons_import_attempt_name_uidx;
-- drop index if exists public.saved_inventories_import_attempt_name_uidx;
-- alter table public.saved_comparisons drop column if exists import_attempt_id;
-- alter table public.saved_inventories drop column if exists import_attempt_id;
-- Dropping import_attempt_id does not delete inventory or comparison rows.
