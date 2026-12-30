-- ============================================================
-- 039: Explore Markets
--   * Market facts can be linked to a city (industry already existed) and
--     record who wrote them: BizMind from an approved document, or staff
--   * market_facts(): what signed-in users see — only facts still valid,
--     with the name and link of their sources (sources stay staff-only)
-- Safe to re-run.
-- ============================================================

ALTER TABLE public.market_insights
  ADD COLUMN IF NOT EXISTS city_id    UUID REFERENCES public.cities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origin     TEXT NOT NULL DEFAULT 'ai',
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$ BEGIN
  ALTER TABLE public.market_insights ADD CONSTRAINT market_insights_origin_check CHECK (origin IN ('ai', 'staff'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.market_insights ADD CONSTRAINT market_insights_type_check
    CHECK (insight_type IN ('price', 'demand', 'regulation', 'trend', 'other'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_insights_city ON public.market_insights(city_id);

-- Facts for signed-in users. p_industry / p_city: NULL = any. p_general: also facts
-- that are for the whole country (no industry or city set).
CREATE OR REPLACE FUNCTION public.market_facts(
  p_country TEXT DEFAULT 'RW', p_industry UUID DEFAULT NULL, p_city UUID DEFAULT NULL,
  p_type TEXT DEFAULT NULL, p_search TEXT DEFAULT NULL, p_general BOOLEAN DEFAULT TRUE, p_limit INTEGER DEFAULT 200
) RETURNS TABLE (
  id UUID, insight_type TEXT, title TEXT, content TEXT, confidence NUMERIC, valid_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ, updated_at TIMESTAMPTZ, origin TEXT,
  industry_id UUID, industry_name TEXT, city_id UUID, city_name TEXT, sources JSONB
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.id, m.insight_type, m.title, m.content, m.confidence, m.valid_until, m.created_at, m.updated_at, m.origin,
         m.industry_id, i.name::TEXT, m.city_id, c.name::TEXT,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'url', s.url) ORDER BY s.name)
                     FROM public.research_sources s WHERE s.id = ANY (m.source_ids)), '[]'::jsonb)
    FROM public.market_insights m
    LEFT JOIN public.industries i ON i.id = m.industry_id
    LEFT JOIN public.cities c ON c.id = m.city_id
   WHERE auth.uid() IS NOT NULL
     AND m.country_code = COALESCE(p_country, 'RW')
     AND (m.valid_until IS NULL OR m.valid_until > now())
     AND (p_industry IS NULL OR m.industry_id = p_industry OR (p_general AND m.industry_id IS NULL))
     AND (p_city IS NULL OR m.city_id = p_city OR (p_general AND m.city_id IS NULL))
     AND (p_type IS NULL OR m.insight_type = p_type)
     AND (p_search IS NULL OR m.title ILIKE '%' || p_search || '%' OR m.content ILIKE '%' || p_search || '%')
   ORDER BY (m.industry_id IS NOT NULL OR m.city_id IS NOT NULL) DESC, m.updated_at DESC
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$$;
REVOKE ALL ON FUNCTION public.market_facts(TEXT, UUID, UUID, TEXT, TEXT, BOOLEAN, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.market_facts(TEXT, UUID, UUID, TEXT, TEXT, BOOLEAN, INTEGER) TO authenticated;
