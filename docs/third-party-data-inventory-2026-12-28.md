# Third-party data inventory — 2026-12-28

Read-only counts against the canonical Move production database. No writes.
Counted on 2026-12-28. Company table rows: **5959**.

Google Places content is stored under `companies.verification_sources.google`.
The legacy `companies.google_data` column is present in schema and **empty** (0 rows).

Scraped BBB content is stored under `companies.verification_sources.public_scrape`.
The legacy `companies.public_scrape_data` column is **empty** (0 rows).
Official BBB API refresh writes letter grades onto `companies.bbb_rating` / `bbb_accredited`.

## Database columns and JSON keys

| Location | Keys that hold Google-derived or scraped-BBB content | Rows |
| --- | --- | ---: |
| `companies.google_data` | `rating`, `review_count`, `formatted_address`, `phone`, `website_url`, `review_snippets`, `raw_response`, `name` | 0 |
| `companies.google_data.place_id` | Place ID (allowed to keep) | 0 |
| `companies.verification_sources.google` | object present | 444 |
| `companies.verification_sources.google.place_id` | Place ID (allowed to keep) | 442 |
| `companies.verification_sources.google` content (`rating`, `review_count`, `formatted_address`, `phone`, `website_url`, `review_snippets`, `raw_response`) | stored Places payload | **442** |
| `companies.verification_sources.public_scrape` | `bbb_rating`, `bbb_accredited`, `bbb_review_count`, `bbb_details`, `bbb_profile_url`, `bbb_recent_reviews`, `bbb_file_opened`, `bbb_accredited_since`, `bbb_accreditation_status` | **359** |
| `companies.bbb_rating` not `NR` | official BBB API column (and any copied scrape grade) | 277 |
| `companies.overall_rating` > 0 | often copied from Places at persist time; also used as industry volume | 445 |
| `companies.review_count` > 0 | same | 445 |

`verification_sources` top-level keys in production: `google` 444, `public_scrape` 359, `enrichment_stub` 91, `fmcsa` 90.

Purge draft target is the **442** rows with stored Google Places content. Place ID stays. BBB is display-hidden only; it is not in the purge draft.

### Sample rows (counts only, no secrets)

| Slug | Place ID present | Stored Google rating / count | Snippets | `bbb_rating` column |
| --- | --- | --- | --- | --- |
| `american-van-lines` | yes | 4.2 / 2150 | 3 | F |
| `allied-van-lines` | yes | 3.8 / 6 | 3 | A+ |
| `reliable-carriers` | yes | 4.7 / 258 | 3 | A+ |

American Van Lines FMCSA filings on the census object: BIPD `750` ($750,000), cargo `5` ($5,000). Allied: BIPD `5000` ($5,000,000), cargo `5` ($5,000), bond `75` ($75,000).

## Repo files holding stored Places or scraped BBB payloads

| File | What it holds |
| --- | --- |
| `data/auto-transport-google-enrichment.json` | 11 auto-transport snapshots with rating, review count, address, phone, reviewer snippets, and `raw_response` |
| `data/seed-companies.ts` | seed `bbbRating` / `overallRating` editorial values (not live Places snapshots) |

## Jobs and scripts that write Google Places content

Gated in this packet (`ALLOW_GOOGLE_PLACES_PERSIST=true` required):

- `lib/verification/persist-google-snapshot.ts` (UPDATE only; lookup still runs)
- `actions/refresh-company-verification.ts` (calls persist)
- `actions/admin-refresh-company.ts` (calls persist)
- `scripts/enrich-google-batch.ts` (exits 1 at start unless the flag is set)

Other writers still in the repo (not gated here; listed so they can be turned off later):

- `scripts/reenrich-missing-google.ts`
- `scripts/reenrich-active-companies-full.ts`
- `scripts/enrich-auto-transport.ts`
- `scripts/enrich-container-and-auto-transport.ts`
- `scripts/enrich-google-three.ts`
- `scripts/enrich-local-movers-missing-ratings.ts`
- `scripts/test-enrich-prodigy.ts`
- `lib/portal/reputation-sync.ts`
- `lib/suggestions/approve.ts`
- `lib/suggestions/apply-published-enrichment.ts`
- `lib/suggestions/publish-local-direct.ts`

BBB:

- Official `https://api.bbb.org/api/orgs` ingestion is disabled. `/api/refresh/bbb` returns 410. Vercel crons and `.github/workflows/bbb-refresh.yml` are removed. Stored `companies.bbb_*` columns and `verification_sources.public_scrape` BBB fields stay.
- `lib/verification/public-scrape.ts` still scrapes Trustpilot/Yelp and preserves stored BBB fields on write.
- `actions/refresh-company-verification.ts` applies `preserveStoredBbbInScrape` before writing `verification_sources.public_scrape` / `public_scrape_data`, because production BBB scrape lives in `verification_sources.public_scrape` (359 rows) while the legacy column is empty.
- `computeReputationScore` and `computeAutoTransportReputationScore` ignore stored BBB grades. FMCSA, suggestion, and script writers that recalculate `reputation_score` do not add a BBB bonus. Historical `reputation_score` rows stay until a later authorized rewrite. Public directory payloads already send `reputationScore: 0`.

## MOVE-REMOVE-BBB-API-001A coordination

- `vercel.json` delta is BBB crons only: remove `/api/refresh/bbb?mode=incremental` (`30 7 * * *`) and `mode=full` (`0 4 * * 0`). FMCSA crons, headers, redirects, and unrelated config stay.
- Stale draft PR #253 (`c5/move-fl-county-cache-tags-001`) also edits `vercel.json`, adding only `git.deploymentEnabled` for that C5 branch. This candidate does not touch `git.deploymentEnabled`. Overlap is the same file; reconcilers should keep both hunks.
- Shared with released #311 (Google persist and seed-review stay disabled; this candidate must not reactivate Google ingestion):
  - `actions/admin-refresh-company.ts` — BBB action is a no-op; Google stays gated by `isGooglePlacesIngestionEnabled()`.
  - `actions/refresh-company-verification.ts` — Google persist stays gated; scrape persist preserves stored BBB.
  - `lib/portal/reputation-sync.ts` — BBB and Google writes skipped; FMCSA refresh remains (scheduled modes still paused by #314).
  - `lib/verification/backfill-helpers.ts` / `run-production-backfill.ts` / `persist-backfill.ts` — scrape merge preserves stored BBB; Google persist stays gated.
  - Suggestion publish (`apply-published-enrichment.ts`) keeps an existing scrape when it has `bbb_rating` and incoming does not.
- Scheduled BBB jobs and the admin BBB refresh cannot recreate stored BBB observations. Manual “refresh verification” updates Trustpilot/Yelp only and keeps stored BBB blob fields.
- Historical `companies.bbb_*` columns, `bbb_refresh_runs`, credentials (`BBB_API_KEY` and related keys in `.env.example`), and SQL migrations stay. No production env change, purge SQL, or historical deletion in this candidate.
- FMCSA/SAFER ingestion and `lib/fmcsa/bbb-entity-match.ts` stay.
- Reconciled onto production main `3b444137` which already contains #307, #310, #314, #315, and #311.

## Draft SQL (not applied)

- `supabase/drafts/third-party-content-purge-NOT-APPLIED.sql` — backup 442 rows, strip stored Google keys, keep place ID. SHA-256 `84df6fbeb373df242ee1f782a094098a33daf8b37196cc24e2b5a1c0c2d49ccd`.
- `supabase/drafts/ROLLBACK-third-party-content-purge-NOT-APPLIED.sql` — restore those 442 rows from the backup table. SHA-256 `6189d9f52a985c0411eb7f0611be2bc190bc118935850300e6d17a401bf06a93`.

Neither file is a migration. Do not run without a separate written authorization naming the file and its SHA-256.
