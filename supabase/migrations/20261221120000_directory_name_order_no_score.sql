-- Public directory order no longer uses reputation_score.
-- Default, blank, name, relevance, and legacy reputation sorts are name A-Z, then id.
-- Explicit evidence sorts (rating, reviews, price, years, complaints) are unchanged.
-- Does not drop reputation_score and does not change row data.

BEGIN;

CREATE OR REPLACE FUNCTION public.directory_query_page(
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 24,
  p_search text DEFAULT NULL,
  p_sort text DEFAULT 'name',
  p_min_rating numeric DEFAULT NULL,
  p_max_price numeric DEFAULT NULL,
  p_exclude_local boolean DEFAULT true,
  p_only_full_service boolean DEFAULT false,
  p_only_verified boolean DEFAULT false,
  p_bbb_min text DEFAULT NULL,
  p_role text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_usdot text DEFAULT NULL,
  p_mc text DEFAULT NULL,
  p_candidate_limit integer DEFAULT 250
)
RETURNS TABLE (
  total_count bigint,
  company_id text,
  row_offset integer
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 24), 1), 100);
  v_search text := NULLIF(btrim(COALESCE(p_search, '')), '');
  v_sort text := lower(COALESCE(NULLIF(btrim(p_sort), ''), 'name'));
  v_role text := lower(NULLIF(btrim(COALESCE(p_role, '')), ''));
  v_state text := upper(NULLIF(btrim(COALESCE(p_state, '')), ''));
  v_usdot text := NULLIF(regexp_replace(COALESCE(p_usdot, ''), '\D', '', 'g'), '');
  v_mc text := NULLIF(regexp_replace(COALESCE(p_mc, ''), '\D', '', 'g'), '');
  v_cand integer := LEAST(GREATEST(COALESCE(p_candidate_limit, 250), 24), 500);
  v_bbb_order text[] := ARRAY['C','B-','B','B+','A-','A','A+'];
  v_bbb_min_idx integer := NULL;
BEGIN
  IF p_bbb_min IS NOT NULL AND btrim(p_bbb_min) <> '' THEN
    SELECT i INTO v_bbb_min_idx
      FROM generate_subscripts(v_bbb_order, 1) AS i
     WHERE v_bbb_order[i] = btrim(p_bbb_min);
  END IF;

  RETURN QUERY
  WITH visible AS (
    SELECT c.*
      FROM public.companies c
     WHERE (
             c.publication_state IS NULL
          OR c.publication_state IN ('PUBLISHABLE', 'INDEXABLE', 'VERIFIED')
           )
       AND (
             NOT COALESCE(p_exclude_local, true)
          OR c.service_scope IS DISTINCT FROM 'intrastate'
           )
       AND (p_min_rating IS NULL OR COALESCE(c.overall_rating, 0) >= p_min_rating)
       AND (
             p_max_price IS NULL
          OR (COALESCE(c.avg_price_per_move, 0) > 0 AND c.avg_price_per_move <= p_max_price)
           )
       AND (
             NOT COALESCE(p_only_full_service, false)
          OR COALESCE(c.services::text, '') ILIKE '%Full Service%'
           )
       AND (
             NOT COALESCE(p_only_verified, false)
          OR (
               c.usdot_number IS NOT NULL AND btrim(c.usdot_number) <> ''
               AND COALESCE(c.out_of_service, false) = false
               AND c.authority_active IS DISTINCT FROM false
             )
           )
       AND (
             v_bbb_min_idx IS NULL
          OR (
               c.bbb_rating = ANY (v_bbb_order)
               AND array_position(v_bbb_order, c.bbb_rating) >= v_bbb_min_idx
             )
           )
       AND (
             v_usdot IS NULL
          OR regexp_replace(COALESCE(c.usdot_number, ''), '\D', '', 'g') = v_usdot
           )
       AND (
             v_mc IS NULL
          OR regexp_replace(COALESCE(c.mc_number, ''), '\D', '', 'g') = v_mc
           )
       AND (
             v_state IS NULL
          OR COALESCE(c.coverage, '') ILIKE '%national%'
          OR COALESCE(c.coverage, '') ILIKE '%nationwide%'
          OR COALESCE(c.coverage, '') ILIKE '%continental%'
          OR COALESCE(c.coverage, '') ILIKE '%all 50%'
          OR COALESCE(c.coverage, '') ILIKE '%united states%'
          OR c.coverage IS NULL
          OR btrim(c.coverage) = ''
          OR upper(COALESCE(c.headquarters, '')) LIKE '%,' || ' ' || v_state
          OR upper(COALESCE(c.headquarters, '')) LIKE '% ' || v_state || '%'
          OR upper(COALESCE(c.coverage, '')) LIKE '%' || v_state || '%'
          OR COALESCE(c.coverage_counties::text, '') ILIKE '%' || lower(v_state) || '%'
           )
       AND (
             v_role IS NULL
          OR (
               v_role = 'local mover'
               AND (
                 c.service_scope = 'intrastate'
                 OR EXISTS (
                   SELECT 1 FROM public.provider_capability pc
                    WHERE pc.company_id = c.id
                      AND pc.capability IN ('hhg_intrastate', 'hhg_local')
                      AND pc.evidence_state <> 'REVIEW_REQUIRED'
                 )
               )
             )
          OR (
               v_role = 'carrier'
               AND EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_interstate_carrier'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
               AND NOT EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_broker'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
             )
          OR (
               v_role = 'broker'
               AND EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_broker'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
               AND NOT EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_interstate_carrier'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
             )
          OR (
               v_role IN ('carrier / broker', 'carrier/broker')
               AND EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_interstate_carrier'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
               AND EXISTS (
                 SELECT 1 FROM public.provider_capability pc
                  WHERE pc.company_id = c.id
                    AND pc.capability = 'hhg_broker'
                    AND pc.evidence_state <> 'REVIEW_REQUIRED'
               )
             )
           )
       AND (
             v_search IS NULL
          OR v_usdot IS NOT NULL
          OR v_mc IS NOT NULL
          OR lower(COALESCE(c.name, '')) = lower(v_search)
          OR lower(COALESCE(c.fmcsa_legal_name, '')) = lower(v_search)
          OR lower(COALESCE(c.slug, '')) = lower(regexp_replace(v_search, '\s+', '-', 'g'))
          OR lower(COALESCE(c.name, '')) LIKE lower(v_search) || '%'
          OR lower(COALESCE(c.fmcsa_legal_name, '')) LIKE lower(v_search) || '%'
          OR lower(COALESCE(c.slug, '')) LIKE lower(regexp_replace(v_search, '\s+', '-', 'g')) || '%'
          OR lower(COALESCE(c.name, '')) LIKE '%' || lower(v_search) || '%'
          OR lower(COALESCE(c.fmcsa_legal_name, '')) LIKE '%' || lower(v_search) || '%'
          OR lower(COALESCE(c.slug, '')) LIKE '%' || lower(regexp_replace(v_search, '\s+', '-', 'g')) || '%'
          -- Only treat digit-bearing queries as regulatory equality (avoid '' = '' matching all empty MC/USDOT).
          OR (
               length(regexp_replace(v_search, '\D', '', 'g')) >= 3
           AND regexp_replace(COALESCE(c.usdot_number, ''), '\D', '', 'g')
               = regexp_replace(v_search, '\D', '', 'g')
             )
          OR (
               length(regexp_replace(v_search, '\D', '', 'g')) >= 3
           AND regexp_replace(COALESCE(c.mc_number, ''), '\D', '', 'g')
               = regexp_replace(v_search, '\D', '', 'g')
             )
           )
  ),
  ranked AS (
    SELECT
      v.id,
      CASE v_sort
        WHEN 'rating' THEN row_number() OVER (ORDER BY COALESCE(v.overall_rating, 0) DESC, v.id ASC)
        WHEN 'reviews' THEN row_number() OVER (ORDER BY COALESCE(v.review_count, 0) DESC, v.id ASC)
        WHEN 'price-low' THEN row_number() OVER (
          ORDER BY
            CASE WHEN COALESCE(v.avg_price_per_move, 0) > 0 THEN 0 ELSE 1 END,
            COALESCE(v.avg_price_per_move, 0) ASC,
            v.id ASC
        )
        WHEN 'price-high' THEN row_number() OVER (
          ORDER BY
            CASE WHEN COALESCE(v.avg_price_per_move, 0) > 0 THEN 0 ELSE 1 END,
            COALESCE(v.avg_price_per_move, 0) DESC,
            v.id ASC
        )
        WHEN 'years' THEN row_number() OVER (ORDER BY COALESCE(v.years_in_business, 0) DESC, v.id ASC)
        WHEN 'complaints' THEN row_number() OVER (
          ORDER BY
            CASE WHEN COALESCE(v.fmcsa_shipments, 0) > 0 THEN 0 ELSE 1 END,
            CASE
              WHEN COALESCE(v.fmcsa_shipments, 0) > 0
                THEN COALESCE(v.fmcsa_complaints, 0)::numeric / v.fmcsa_shipments::numeric
              ELSE NULL
            END ASC NULLS LAST,
            v.id ASC
        )
        WHEN 'name' THEN row_number() OVER (ORDER BY lower(COALESCE(v.name, '')) ASC, v.id ASC)
        WHEN 'reputation' THEN row_number() OVER (ORDER BY lower(COALESCE(v.name, '')) ASC, v.id ASC)
        WHEN 'relevance' THEN row_number() OVER (ORDER BY lower(COALESCE(v.name, '')) ASC, v.id ASC)
        ELSE row_number() OVER (ORDER BY lower(COALESCE(v.name, '')) ASC, v.id ASC)
      END AS rn,
      count(*) OVER () AS total
      FROM visible v
  ),
  -- For text search without exact regulatory match, cap candidate pool before offset
  limited AS (
    SELECT r.id, r.rn, r.total
      FROM ranked r
     WHERE v_search IS NULL OR v_usdot IS NOT NULL OR v_mc IS NOT NULL OR r.rn <= v_cand
  ),
  paged AS (
    SELECT l.id, l.rn, l.total,
           CASE
             WHEN v_search IS NOT NULL AND v_usdot IS NULL AND v_mc IS NULL
               THEN (l.rn - 1)::integer  -- candidate pool; Node may rerank
             ELSE (l.rn - 1)::integer
           END AS off
      FROM limited l
     WHERE
       -- Exact / non-search paths: true DB pagination
       ((v_search IS NULL OR v_usdot IS NOT NULL OR v_mc IS NOT NULL)
         AND l.rn > v_offset
         AND l.rn <= v_offset + v_limit)
       -- Text search: return bounded candidates for Node rerank (offset applied in Node)
       OR (v_search IS NOT NULL AND v_usdot IS NULL AND v_mc IS NULL)
  )
  SELECT p.total::bigint, p.id::text, p.off
    FROM paged p
   ORDER BY p.rn;
END;
$$;

COMMENT ON FUNCTION public.directory_query_page IS
  'Public directory page. Default and legacy reputation sorts are name A-Z, not a quality rank. SECURITY INVOKER.';

GRANT EXECUTE ON FUNCTION public.directory_query_page(
  integer, integer, text, text, numeric, numeric, boolean, boolean, boolean, text, text, text, text, text, integer
) TO anon, authenticated, service_role;

COMMIT;
