-- NOT APPLIED.
-- Do not move this file into supabase/migrations.
-- Do not run it without a separate written authorization naming this file and its SHA-256.
--
-- Restores companies.google_data and companies.verification_sources from
-- public.third_party_google_content_backup_20261228, which the matching
-- purge draft creates before it writes.
--
-- Expected backup rows: 442.
-- One transaction. Refuses if the backup count is not 442, or if restore
-- does not return every backup row to its saved JSON.

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

DO $$
DECLARE
  matched integer;
BEGIN
  SELECT COUNT(*) INTO matched FROM public.third_party_google_content_backup_20261228;
  IF matched <> 442 THEN
    RAISE EXCEPTION 'refusing rollback: expected 442 backup rows, found %', matched;
  END IF;
END $$;

UPDATE public.companies AS c
SET
  google_data = b.google_data,
  verification_sources = b.verification_sources
FROM public.third_party_google_content_backup_20261228 AS b
WHERE c.id = b.company_id;

DO $$
DECLARE
  restored integer;
BEGIN
  SELECT COUNT(*) INTO restored
  FROM public.companies AS c
  JOIN public.third_party_google_content_backup_20261228 AS b
    ON b.company_id = c.id
  WHERE c.google_data IS NOT DISTINCT FROM b.google_data
    AND c.verification_sources IS NOT DISTINCT FROM b.verification_sources;
  IF restored <> 442 THEN
    RAISE EXCEPTION 'refusing rollback: restored % of 442 backup rows', restored;
  END IF;
END $$;

COMMIT;
