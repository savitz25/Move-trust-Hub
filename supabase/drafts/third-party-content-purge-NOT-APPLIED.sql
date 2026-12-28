-- NOT APPLIED.
-- Do not move this file into supabase/migrations.
-- Do not run it without a separate written authorization naming this file and its SHA-256.
--
-- MOVE-THIRD-PARTY-DATA-001
-- Strip stored Google Places content from companies.verification_sources.google
-- (and companies.google_data if present). Keep place_id and structural fields.
-- Does not touch scraped BBB, bbb_rating, overall_rating, or review_count.
--
-- Read-only inventory 2026-12-28: 442 companies hold Google Places content
-- under verification_sources.google. google_data is empty.
--
-- Safety:
--   * Creates backup table public.third_party_google_content_backup_20261228 first.
--   * One transaction.
--   * Refuses if the backup table is not empty at start.
--   * Refuses if the matched count is not exactly 442.
--   * Refuses if any of those rows still hold content keys after the UPDATE.
-- Rollback: ROLLBACK-third-party-content-purge-NOT-APPLIED.sql

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';

CREATE TABLE IF NOT EXISTS public.third_party_google_content_backup_20261228 (
  company_id uuid PRIMARY KEY,
  google_data jsonb,
  verification_sources jsonb,
  backed_up_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  existing integer;
BEGIN
  SELECT COUNT(*) INTO existing FROM public.third_party_google_content_backup_20261228;
  IF existing <> 0 THEN
    RAISE EXCEPTION 'refusing: backup table already has % rows', existing;
  END IF;
END $$;

INSERT INTO public.third_party_google_content_backup_20261228 (
  company_id,
  google_data,
  verification_sources
)
SELECT c.id, c.google_data, c.verification_sources
FROM public.companies c
WHERE
  c.google_data ? 'rating'
  OR c.google_data ? 'review_count'
  OR COALESCE(c.google_data->>'formatted_address', '') <> ''
  OR COALESCE(c.google_data->>'phone', '') <> ''
  OR COALESCE(c.google_data->>'website_url', '') <> ''
  OR (
    jsonb_typeof(c.google_data->'review_snippets') = 'array'
    AND jsonb_array_length(c.google_data->'review_snippets') > 0
  )
  OR c.google_data->'raw_response' IS NOT NULL
  OR c.verification_sources->'google' ? 'rating'
  OR c.verification_sources->'google' ? 'review_count'
  OR COALESCE(c.verification_sources#>>'{google,formatted_address}', '') <> ''
  OR COALESCE(c.verification_sources#>>'{google,phone}', '') <> ''
  OR COALESCE(c.verification_sources#>>'{google,website_url}', '') <> ''
  OR (
    jsonb_typeof(c.verification_sources->'google'->'review_snippets') = 'array'
    AND jsonb_array_length(c.verification_sources->'google'->'review_snippets') > 0
  )
  OR c.verification_sources->'google'->'raw_response' IS NOT NULL;

DO $$
DECLARE
  matched integer;
BEGIN
  SELECT COUNT(*) INTO matched FROM public.third_party_google_content_backup_20261228;
  IF matched <> 442 THEN
    RAISE EXCEPTION 'refusing: expected 442 matching companies, found %', matched;
  END IF;
END $$;

UPDATE public.companies AS c
SET
  google_data = CASE
    WHEN c.google_data IS NULL THEN NULL
    ELSE (
      c.google_data
      - 'rating'
      - 'review_count'
      - 'formatted_address'
      - 'phone'
      - 'website_url'
      - 'review_snippets'
      - 'raw_response'
      - 'name'
    )
  END,
  verification_sources = CASE
    WHEN c.verification_sources ? 'google' THEN
      jsonb_set(
        c.verification_sources,
        '{google}',
        (
          c.verification_sources->'google'
          - 'rating'
          - 'review_count'
          - 'formatted_address'
          - 'phone'
          - 'website_url'
          - 'review_snippets'
          - 'raw_response'
          - 'name'
        ),
        false
      )
    ELSE c.verification_sources
  END
FROM public.third_party_google_content_backup_20261228 AS b
WHERE c.id = b.company_id;

DO $$
DECLARE
  remaining integer;
BEGIN
  SELECT COUNT(*) INTO remaining
  FROM public.companies AS c
  JOIN public.third_party_google_content_backup_20261228 AS b
    ON b.company_id = c.id
  WHERE
    c.google_data ? 'rating'
    OR c.google_data ? 'review_count'
    OR COALESCE(c.google_data->>'formatted_address', '') <> ''
    OR COALESCE(c.google_data->>'phone', '') <> ''
    OR COALESCE(c.google_data->>'website_url', '') <> ''
    OR (
      jsonb_typeof(c.google_data->'review_snippets') = 'array'
      AND jsonb_array_length(c.google_data->'review_snippets') > 0
    )
    OR c.google_data->'raw_response' IS NOT NULL
    OR c.verification_sources->'google' ? 'rating'
    OR c.verification_sources->'google' ? 'review_count'
    OR COALESCE(c.verification_sources#>>'{google,formatted_address}', '') <> ''
    OR COALESCE(c.verification_sources#>>'{google,phone}', '') <> ''
    OR COALESCE(c.verification_sources#>>'{google,website_url}', '') <> ''
    OR (
      jsonb_typeof(c.verification_sources->'google'->'review_snippets') = 'array'
      AND jsonb_array_length(c.verification_sources->'google'->'review_snippets') > 0
    )
    OR c.verification_sources->'google'->'raw_response' IS NOT NULL;
  IF remaining <> 0 THEN
    RAISE EXCEPTION 'refusing: % backup rows still hold Google content after strip', remaining;
  END IF;
END $$;

COMMIT;
