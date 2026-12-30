-- ============================================================
-- 038: Business plans for businesses, with version history
--   * business_plan_versions: every saved change is a new version (never rewritten)
--   * Plans are created and changed only through the functions below, so the
--     history can't be skipped; reading and deleting follow business access
--   * "Start this business" copies the idea's plan into the business
--   * Businesses already started from an idea get their plan now
-- Safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.business_plan_versions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id       UUID        NOT NULL REFERENCES public.business_plans(id) ON DELETE CASCADE,
  business_id   UUID        NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  version_no    INTEGER     NOT NULL,
  content       JSONB       NOT NULL DEFAULT '{}',
  source        TEXT        NOT NULL CHECK (source IN ('copy', 'user', 'restore', 'new')),
  note          TEXT,
  restored_from UUID        REFERENCES public.business_plan_versions(id) ON DELETE SET NULL,
  created_by    UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, version_no)
);
CREATE INDEX IF NOT EXISTS idx_plan_versions_plan ON public.business_plan_versions(plan_id, version_no DESC);

ALTER TABLE public.business_plans ADD COLUMN IF NOT EXISTS idea_id UUID REFERENCES public.business_ideas(id) ON DELETE SET NULL;

-- A plan's author leaving must not block deleting their account (the plan stays with the business)
ALTER TABLE public.business_plans ALTER COLUMN created_by DROP NOT NULL;
DO $$ BEGIN
  ALTER TABLE public.business_plans DROP CONSTRAINT IF EXISTS business_plans_created_by_fkey;
  ALTER TABLE public.business_plans ADD CONSTRAINT business_plans_created_by_fkey
    FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
END $$;

-- ---------- Row-level security ----------
ALTER TABLE public.business_plan_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plans_access" ON public.business_plans;
DROP POLICY IF EXISTS "plans_read" ON public.business_plans;
DROP POLICY IF EXISTS "plans_delete" ON public.business_plans;
CREATE POLICY "plans_read" ON public.business_plans
  FOR SELECT USING (public.can_access_business(business_id) OR public.is_support_staff());
CREATE POLICY "plans_delete" ON public.business_plans
  FOR DELETE USING (public.can_access_business(business_id));
-- No INSERT / UPDATE policy: use create_business_plan / save_business_plan_version / rename_business_plan

DROP POLICY IF EXISTS "plan_versions_read" ON public.business_plan_versions;
CREATE POLICY "plan_versions_read" ON public.business_plan_versions
  FOR SELECT USING (public.can_access_business(business_id) OR public.is_support_staff());

REVOKE INSERT, UPDATE ON public.business_plans FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.business_plan_versions FROM authenticated, anon;

-- ---------- Functions ----------
-- Saves a new version of a plan and makes it current.
CREATE OR REPLACE FUNCTION public.save_business_plan_version(
  p_plan UUID, p_content JSONB, p_source TEXT DEFAULT 'user', p_note TEXT DEFAULT NULL, p_restored_from UUID DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  pl   public.business_plans;
  v_id UUID;
  v_no INTEGER;
BEGIN
  IF p_source NOT IN ('copy', 'user', 'restore', 'new') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  IF jsonb_typeof(COALESCE(p_content, 'null'::jsonb)) <> 'object' THEN RAISE EXCEPTION 'Invalid plan'; END IF;
  IF length(p_content::text) > 200000 THEN RAISE EXCEPTION 'The plan is too long'; END IF;

  SELECT * INTO pl FROM public.business_plans WHERE id = p_plan FOR UPDATE;
  IF pl.id IS NULL OR (auth.uid() IS NOT NULL AND NOT public.can_access_business(pl.business_id)) THEN
    RAISE EXCEPTION 'Plan not found' USING ERRCODE = '42501';
  END IF;
  IF p_restored_from IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_plan_versions WHERE id = p_restored_from AND plan_id = pl.id) THEN
    RAISE EXCEPTION 'Version not found';
  END IF;

  SELECT COALESCE(max(version_no), 0) + 1 INTO v_no FROM public.business_plan_versions WHERE plan_id = pl.id;
  INSERT INTO public.business_plan_versions (plan_id, business_id, version_no, content, source, note, restored_from, created_by)
  VALUES (pl.id, pl.business_id, v_no, p_content, p_source, left(p_note, 300), p_restored_from, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.business_plans SET content = p_content, version = v_no, updated_at = now() WHERE id = pl.id;
  RETURN jsonb_build_object('id', v_id, 'version_no', v_no);
END;
$$;

-- Creates a plan for a business (with its first version).
CREATE OR REPLACE FUNCTION public.create_business_plan(
  p_business UUID, p_title TEXT, p_content JSONB DEFAULT '{}', p_source TEXT DEFAULT 'new', p_idea UUID DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_plan UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.can_access_business(p_business) THEN
    RAISE EXCEPTION 'Business not found' USING ERRCODE = '42501';
  END IF;
  IF length(trim(COALESCE(p_title, ''))) < 2 THEN RAISE EXCEPTION 'Give the plan a name'; END IF;
  IF p_idea IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.business_ideas WHERE id = p_idea AND (auth.uid() IS NULL OR user_id = auth.uid())) THEN
    RAISE EXCEPTION 'Idea not found';
  END IF;

  INSERT INTO public.business_plans (business_id, created_by, title, status, content, version, idea_id)
  VALUES (p_business, auth.uid(), left(trim(p_title), 150), 'ACTIVE', '{}', 0, p_idea)
  RETURNING id INTO v_plan;
  PERFORM public.save_business_plan_version(v_plan, COALESCE(p_content, '{}'), p_source,
    CASE p_source WHEN 'copy' THEN 'Copied from the idea' ELSE 'Plan created' END);
  RETURN v_plan;
END;
$$;

CREATE OR REPLACE FUNCTION public.rename_business_plan(p_plan UUID, p_title TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_biz UUID;
BEGIN
  SELECT business_id INTO v_biz FROM public.business_plans WHERE id = p_plan;
  IF v_biz IS NULL OR NOT public.can_access_business(v_biz) THEN RAISE EXCEPTION 'Plan not found' USING ERRCODE = '42501'; END IF;
  IF length(trim(COALESCE(p_title, ''))) < 2 THEN RAISE EXCEPTION 'Give the plan a name'; END IF;
  UPDATE public.business_plans SET title = left(trim(p_title), 150), updated_at = now() WHERE id = p_plan;
END;
$$;

-- Copies an idea's current plan into the business it became (once). Returns the plan id, or NULL.
CREATE OR REPLACE FUNCTION public.copy_idea_plan_to_business(p_idea UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i public.business_ideas;
  v_content JSONB;
  v_plan UUID;
BEGIN
  SELECT * INTO i FROM public.business_ideas WHERE id = p_idea;
  IF i.id IS NULL OR i.business_id IS NULL THEN RETURN NULL; END IF;
  IF auth.uid() IS NOT NULL AND (i.user_id <> auth.uid() OR NOT public.can_access_business(i.business_id)) THEN RETURN NULL; END IF;
  SELECT id INTO v_plan FROM public.business_plans WHERE business_id = i.business_id AND idea_id = i.id LIMIT 1;
  IF v_plan IS NOT NULL THEN RETURN v_plan; END IF;

  SELECT v.content INTO v_content
    FROM public.idea_sections s JOIN public.idea_section_versions v ON v.id = s.current_version_id
   WHERE s.idea_id = i.id AND s.section_type = 'plan';
  IF v_content IS NULL THEN RETURN NULL; END IF;

  INSERT INTO public.business_plans (business_id, created_by, title, status, content, version, idea_id)
  VALUES (i.business_id, i.user_id, left('Business plan: ' || i.title, 150), 'ACTIVE', '{}', 0, i.id)
  RETURNING id INTO v_plan;
  PERFORM public.save_business_plan_version(v_plan, v_content, 'copy', 'Copied from the idea');
  -- The first version is the idea owner's, also when copied by the system
  UPDATE public.business_plan_versions SET created_by = i.user_id WHERE plan_id = v_plan AND created_by IS NULL;
  RETURN v_plan;
END;
$$;

REVOKE ALL ON FUNCTION public.save_business_plan_version(UUID, JSONB, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_business_plan(UUID, TEXT, JSONB, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.rename_business_plan(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.copy_idea_plan_to_business(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_business_plan_version(UUID, JSONB, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_business_plan(UUID, TEXT, JSONB, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rename_business_plan(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.copy_idea_plan_to_business(UUID) TO authenticated;

-- ---------- Businesses already started from an idea ----------
DO $$ DECLARE r RECORD; BEGIN
  FOR r IN SELECT id FROM public.business_ideas WHERE business_id IS NOT NULL LOOP
    PERFORM public.copy_idea_plan_to_business(r.id);
  END LOOP;
END $$;
