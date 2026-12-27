-- Idea workspace: every saved idea owns its own Market, Plan, Finance, Report and
-- Inventory sections, each with an immutable version history.
-- Run order: 16 (depends on 006, 011)
--
-- Isolation: every row carries idea_id + user_id (copied from the parent by
-- triggers, never trusted from the client), and RLS limits reads to the owner.
-- Immutability: users have no INSERT/UPDATE/DELETE rights on versions or their
-- lines; all writes go through SECURITY DEFINER functions that check ownership.
-- Money: amounts live in NUMERIC(15,2) columns (idea_financial_lines,
-- idea_inventory_lines), never inside JSON.
-- Safe to re-run.

-- ============================================================
-- TABLES
-- ============================================================
CREATE TABLE IF NOT EXISTS public.idea_sections (
  id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id            UUID        NOT NULL REFERENCES public.business_ideas(id) ON DELETE CASCADE,
  user_id            UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_type       TEXT        NOT NULL CHECK (section_type IN ('market', 'plan', 'finance', 'inventory', 'report')),
  current_version_id UUID,
  status             TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'generating', 'ready', 'failed')),
  last_error         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (idea_id, section_type)
);

CREATE INDEX IF NOT EXISTS idx_idea_sections_user ON public.idea_sections(user_id);

CREATE TABLE IF NOT EXISTS public.idea_section_versions (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id        UUID        NOT NULL REFERENCES public.idea_sections(id) ON DELETE CASCADE,
  idea_id           UUID        NOT NULL REFERENCES public.business_ideas(id) ON DELETE CASCADE,
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  section_type      TEXT        NOT NULL,
  version_no        INTEGER     NOT NULL,
  content           JSONB       NOT NULL DEFAULT '{}',
  source            TEXT        NOT NULL CHECK (source IN ('ai', 'user', 'restore')),
  instruction       TEXT,
  restored_from     UUID        REFERENCES public.idea_section_versions(id) ON DELETE SET NULL,
  model_version_id  UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  prompt_version_id UUID        REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  created_by        UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (section_id, version_no)
);

CREATE INDEX IF NOT EXISTS idx_idea_versions_section ON public.idea_section_versions(section_id, version_no DESC);
CREATE INDEX IF NOT EXISTS idx_idea_versions_idea ON public.idea_section_versions(idea_id);

DO $$ BEGIN
  ALTER TABLE public.idea_sections
    ADD CONSTRAINT idea_sections_current_version_fk
    FOREIGN KEY (current_version_id) REFERENCES public.idea_section_versions(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Finance figures of one finance version (startup costs, monthly costs, revenue)
CREATE TABLE IF NOT EXISTS public.idea_financial_lines (
  id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id  UUID          NOT NULL REFERENCES public.idea_section_versions(id) ON DELETE CASCADE,
  idea_id     UUID          NOT NULL REFERENCES public.business_ideas(id) ON DELETE CASCADE,
  user_id     UUID          NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind        TEXT          NOT NULL CHECK (kind IN ('startup', 'monthly_cost', 'revenue')),
  label       TEXT          NOT NULL,
  amount      NUMERIC(15,2) NOT NULL CHECK (amount >= 0),
  note        TEXT,
  sort_order  INTEGER       NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_idea_fin_lines_version ON public.idea_financial_lines(version_id, kind, sort_order);

-- Starter stock list of one inventory version
CREATE TABLE IF NOT EXISTS public.idea_inventory_lines (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id    UUID          NOT NULL REFERENCES public.idea_section_versions(id) ON DELETE CASCADE,
  idea_id       UUID          NOT NULL REFERENCES public.business_ideas(id) ON DELETE CASCADE,
  user_id       UUID          NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name          TEXT          NOT NULL,
  category      TEXT,
  quantity      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit          TEXT,
  unit_cost     NUMERIC(15,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  supplier_hint TEXT,
  sort_order    INTEGER       NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_idea_inv_lines_version ON public.idea_inventory_lines(version_id, sort_order);

-- History of the idea's own overview fields (title, costs, summary...)
CREATE TABLE IF NOT EXISTS public.idea_revisions (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_id     UUID        NOT NULL REFERENCES public.business_ideas(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  revision_no INTEGER     NOT NULL,
  title       TEXT        NOT NULL,
  summary     TEXT,
  industry_name TEXT,
  location    TEXT,
  startup_cost_rwf    NUMERIC(15,2),
  monthly_revenue_rwf NUMERIC(15,2),
  target_customers TEXT,
  revenue_model    TEXT,
  next_steps  JSONB       NOT NULL DEFAULT '[]',
  risks       JSONB       NOT NULL DEFAULT '[]',
  changed_by  UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (idea_id, revision_no)
);

DROP TRIGGER IF EXISTS idea_sections_updated_at ON public.idea_sections;
CREATE TRIGGER idea_sections_updated_at BEFORE UPDATE ON public.idea_sections
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- RLS: owners read their own rows; support staff read; no direct writes
-- ============================================================
ALTER TABLE public.idea_sections         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idea_section_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idea_financial_lines  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idea_inventory_lines  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idea_revisions        ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['idea_sections', 'idea_section_versions', 'idea_financial_lines', 'idea_inventory_lines', 'idea_revisions'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_own_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (user_id = auth.uid())', t || '_own_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_support_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.is_support_staff())', t || '_support_read', t);
  END LOOP;
END $$;

-- ============================================================
-- SECTIONS ARE CREATED AUTOMATICALLY FOR EVERY IDEA
-- ============================================================
CREATE OR REPLACE FUNCTION public.create_idea_sections()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.idea_sections (idea_id, user_id, section_type)
  SELECT NEW.id, NEW.user_id, s
    FROM unnest(ARRAY['market', 'plan', 'finance', 'inventory', 'report']) AS s
  ON CONFLICT (idea_id, section_type) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS business_ideas_create_sections ON public.business_ideas;
CREATE TRIGGER business_ideas_create_sections AFTER INSERT ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.create_idea_sections();

-- Backfill ideas saved before this migration
INSERT INTO public.idea_sections (idea_id, user_id, section_type)
SELECT i.id, i.user_id, s
  FROM public.business_ideas i
 CROSS JOIN unnest(ARRAY['market', 'plan', 'finance', 'inventory', 'report']) AS s
ON CONFLICT (idea_id, section_type) DO NOTHING;

-- ============================================================
-- IDEA OVERVIEW HISTORY: snapshot on insert and on every content change
-- ============================================================
CREATE OR REPLACE FUNCTION public.snapshot_idea_revision()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
     (NEW.title, NEW.summary, NEW.industry_name, NEW.location, NEW.startup_cost_rwf, NEW.monthly_revenue_rwf,
      NEW.target_customers, NEW.revenue_model, NEW.next_steps, NEW.risks)
     IS NOT DISTINCT FROM
     (OLD.title, OLD.summary, OLD.industry_name, OLD.location, OLD.startup_cost_rwf, OLD.monthly_revenue_rwf,
      OLD.target_customers, OLD.revenue_model, OLD.next_steps, OLD.risks) THEN
    RETURN NEW; -- status/link changes only: not a new revision
  END IF;

  INSERT INTO public.idea_revisions
    (idea_id, user_id, revision_no, title, summary, industry_name, location, startup_cost_rwf,
     monthly_revenue_rwf, target_customers, revenue_model, next_steps, risks, changed_by)
  VALUES
    (NEW.id, NEW.user_id,
     COALESCE((SELECT max(revision_no) FROM public.idea_revisions WHERE idea_id = NEW.id), 0) + 1,
     NEW.title, NEW.summary, NEW.industry_name, NEW.location, NEW.startup_cost_rwf,
     NEW.monthly_revenue_rwf, NEW.target_customers, NEW.revenue_model, NEW.next_steps, NEW.risks, auth.uid());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS business_ideas_revision ON public.business_ideas;
CREATE TRIGGER business_ideas_revision AFTER INSERT OR UPDATE ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.snapshot_idea_revision();

INSERT INTO public.idea_revisions
  (idea_id, user_id, revision_no, title, summary, industry_name, location, startup_cost_rwf,
   monthly_revenue_rwf, target_customers, revenue_model, next_steps, risks, changed_by, created_at)
SELECT i.id, i.user_id, 1, i.title, i.summary, i.industry_name, i.location, i.startup_cost_rwf,
       i.monthly_revenue_rwf, i.target_customers, i.revenue_model, i.next_steps, i.risks, i.user_id, i.created_at
  FROM public.business_ideas i
 WHERE NOT EXISTS (SELECT 1 FROM public.idea_revisions r WHERE r.idea_id = i.id);

-- ============================================================
-- WRITE API (the only way to change sections)
-- ============================================================

-- Owner check used by all write functions; locks the section row so version
-- numbers are assigned one at a time.
CREATE OR REPLACE FUNCTION public.lock_own_idea_section(p_section_id UUID)
RETURNS public.idea_sections LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.idea_sections;
BEGIN
  SELECT * INTO s FROM public.idea_sections WHERE id = p_section_id FOR UPDATE;
  IF s.id IS NULL OR s.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Section not found' USING ERRCODE = '42501';
  END IF;
  RETURN s;
END;
$$;

-- Saves a new version. p_content holds the section's text; for finance it may
-- also hold "startup_costs" / "monthly_costs" / "revenue_streams" arrays and for
-- inventory an "items" array: those go into the typed NUMERIC tables and are
-- removed from the stored JSON.
CREATE OR REPLACE FUNCTION public.save_idea_section_version(
  p_section_id        UUID,
  p_content           JSONB,
  p_source            TEXT DEFAULT 'ai',
  p_instruction       TEXT DEFAULT NULL,
  p_model_version_id  UUID DEFAULT NULL,
  p_prompt_version_id UUID DEFAULT NULL,
  p_restored_from     UUID DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s       public.idea_sections;
  v_id    UUID;
  v_no    INTEGER;
  v_text  JSONB := COALESCE(p_content, '{}'::jsonb);
  kinds   TEXT[] := ARRAY['startup_costs', 'monthly_costs', 'revenue_streams'];
  kind_db TEXT[] := ARRAY['startup', 'monthly_cost', 'revenue'];
  i       INTEGER;
BEGIN
  IF p_source NOT IN ('ai', 'user', 'restore') THEN
    RAISE EXCEPTION 'Invalid source';
  END IF;
  s := public.lock_own_idea_section(p_section_id);

  IF s.section_type = 'finance' THEN
    v_text := v_text - 'startup_costs' - 'monthly_costs' - 'revenue_streams';
  ELSIF s.section_type = 'inventory' THEN
    v_text := v_text - 'items';
  END IF;

  SELECT COALESCE(max(version_no), 0) + 1 INTO v_no
    FROM public.idea_section_versions WHERE section_id = s.id;

  INSERT INTO public.idea_section_versions
    (section_id, idea_id, user_id, section_type, version_no, content, source, instruction,
     restored_from, model_version_id, prompt_version_id, created_by)
  VALUES
    (s.id, s.idea_id, s.user_id, s.section_type, v_no, v_text, p_source, left(p_instruction, 500),
     p_restored_from, p_model_version_id, p_prompt_version_id, auth.uid())
  RETURNING id INTO v_id;

  IF s.section_type = 'finance' THEN
    FOR i IN 1..3 LOOP
      INSERT INTO public.idea_financial_lines (version_id, idea_id, user_id, kind, label, amount, note, sort_order)
      SELECT v_id, s.idea_id, s.user_id, kind_db[i],
             left(COALESCE(NULLIF(trim(e.value->>'label'), ''), 'Item'), 200),
             round(GREATEST(COALESCE((e.value->>'amount')::numeric, 0), 0), 2),
             left(e.value->>'note', 500),
             e.ordinality::int
        FROM jsonb_array_elements(COALESCE(p_content->kinds[i], '[]'::jsonb)) WITH ORDINALITY AS e(value, ordinality)
       WHERE jsonb_typeof(e.value) = 'object';
    END LOOP;
  ELSIF s.section_type = 'inventory' THEN
    INSERT INTO public.idea_inventory_lines
      (version_id, idea_id, user_id, name, category, quantity, unit, unit_cost, supplier_hint, sort_order)
    SELECT v_id, s.idea_id, s.user_id,
           left(COALESCE(NULLIF(trim(e.value->>'name'), ''), 'Item'), 200),
           left(e.value->>'category', 100),
           round(GREATEST(COALESCE((e.value->>'quantity')::numeric, 0), 0), 2),
           left(e.value->>'unit', 40),
           round(GREATEST(COALESCE((e.value->>'unit_cost')::numeric, 0), 0), 2),
           left(e.value->>'supplier_hint', 200),
           e.ordinality::int
      FROM jsonb_array_elements(COALESCE(p_content->'items', '[]'::jsonb)) WITH ORDINALITY AS e(value, ordinality)
     WHERE jsonb_typeof(e.value) = 'object';
  END IF;

  UPDATE public.idea_sections
     SET current_version_id = v_id, status = 'ready', last_error = NULL
   WHERE id = s.id;

  RETURN jsonb_build_object('id', v_id, 'version_no', v_no);
END;
$$;

-- Marks a section as generating / failed (shown in the UI while the AI works).
CREATE OR REPLACE FUNCTION public.set_idea_section_status(p_section_id UUID, p_status TEXT, p_error TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.idea_sections;
BEGIN
  IF p_status NOT IN ('generating', 'failed', 'ready', 'pending') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;
  s := public.lock_own_idea_section(p_section_id);
  UPDATE public.idea_sections
     SET status = CASE WHEN p_status = 'ready' AND s.current_version_id IS NULL THEN 'pending' ELSE p_status END,
         last_error = CASE WHEN p_status = 'failed' THEN left(p_error, 500) END
   WHERE id = s.id;
END;
$$;

-- Restores an old version by copying it (and its money / stock lines) into a
-- NEW version, so history is never rewritten.
CREATE OR REPLACE FUNCTION public.restore_idea_section_version(p_version_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old     public.idea_section_versions;
  v_full  JSONB;
BEGIN
  SELECT * INTO old FROM public.idea_section_versions WHERE id = p_version_id;
  IF old.id IS NULL OR old.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Version not found' USING ERRCODE = '42501';
  END IF;

  v_full := old.content;
  IF old.section_type = 'finance' THEN
    v_full := v_full
      || jsonb_build_object('startup_costs', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'amount', amount, 'note', note) ORDER BY sort_order)
                                                         FROM public.idea_financial_lines WHERE version_id = old.id AND kind = 'startup'), '[]'::jsonb))
      || jsonb_build_object('monthly_costs', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'amount', amount, 'note', note) ORDER BY sort_order)
                                                         FROM public.idea_financial_lines WHERE version_id = old.id AND kind = 'monthly_cost'), '[]'::jsonb))
      || jsonb_build_object('revenue_streams', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'amount', amount, 'note', note) ORDER BY sort_order)
                                                         FROM public.idea_financial_lines WHERE version_id = old.id AND kind = 'revenue'), '[]'::jsonb));
  ELSIF old.section_type = 'inventory' THEN
    v_full := v_full || jsonb_build_object('items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'category', category, 'quantity', quantity, 'unit', unit,
                                          'unit_cost', unit_cost, 'supplier_hint', supplier_hint) ORDER BY sort_order)
        FROM public.idea_inventory_lines WHERE version_id = old.id), '[]'::jsonb));
  END IF;

  RETURN public.save_idea_section_version(old.section_id, v_full, 'restore',
           'Restored from version ' || old.version_no, NULL, NULL, old.id);
END;
$$;

REVOKE ALL ON FUNCTION public.lock_own_idea_section(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_idea_section_version(UUID, JSONB, TEXT, TEXT, UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_idea_section_status(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_idea_section_version(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_idea_section_version(UUID, JSONB, TEXT, TEXT, UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_idea_section_status(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_idea_section_version(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.create_idea_sections() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.snapshot_idea_revision() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- AI PROMPTS (v1) for each section — edit later in Admin → AI by adding versions
-- ============================================================
INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT v.name, v.prompt_type, v.content, '["idea", "extra"]'::jsonb, true, now()
  FROM (VALUES
  ('Idea market research v1', 'idea_market', $p$You are BizMind's market analyst for small businesses in Rwanda.
Write market research for this business idea. Be specific to the location, use realistic Rwandan context, and say when something is an estimate.
Return ONLY a JSON object with these keys:
{"summary": string (3-5 sentences),
 "customer_segments": [{"name": string, "description": string}],
 "demand": string, "competition": [{"name": string, "notes": string}],
 "pricing": string (typical local prices in RWF), "location_notes": string,
 "opportunities": [string], "threats": [string]}
Write in the language of the idea text.

IDEA:
{{idea}}
{{extra}}$p$),
  ('Idea business plan v1', 'idea_plan', $p$You are BizMind's business plan writer for small businesses in Rwanda.
Write a practical, simple business plan for this idea that a first-time entrepreneur can follow.
Include Rwandan steps where relevant (RDB registration, RRA tax/VAT, district permits, MoMo payments).
Return ONLY a JSON object with these keys:
{"executive_summary": string, "problem": string, "solution": string, "value_proposition": string,
 "marketing": [string], "operations": [string], "team": string, "legal_steps": [string],
 "milestones": [{"when": string, "what": string}]}
Do not include money tables (those are in the finance section). Write in the language of the idea text.

IDEA:
{{idea}}
{{extra}}$p$),
  ('Idea finance plan v1', 'idea_finance', $p$You are BizMind's financial planner for small businesses in Rwanda.
Estimate realistic startup costs, monthly running costs and monthly revenue for this idea, in Rwandan francs, at local prices.
Return ONLY a JSON object with these keys:
{"startup_costs": [{"label": string, "amount": number}],
 "monthly_costs": [{"label": string, "amount": number}],
 "revenue_streams": [{"label": string, "amount": number (expected per month)}],
 "assumptions": [string], "notes": string}
Amounts are plain numbers in RWF with no currency symbols or commas. Stay close to the user's budget if one is given.

IDEA:
{{idea}}
{{extra}}$p$),
  ('Idea starter inventory v1', 'idea_inventory', $p$You are BizMind's operations advisor for small businesses in Rwanda.
List the starter stock, equipment and supplies this business needs to open, with realistic local quantities and unit prices in RWF.
Return ONLY a JSON object with these keys:
{"items": [{"name": string, "category": "stock" | "equipment" | "supplies", "quantity": number, "unit": string,
            "unit_cost": number, "supplier_hint": string (where to buy in Rwanda)}],
 "notes": string}
Numbers are plain numbers with no currency symbols or commas. Keep the list under 25 items.

IDEA:
{{idea}}
{{extra}}$p$),
  ('Idea feasibility report v1', 'idea_report', $p$You are BizMind's senior advisor. Using the idea and its research, plan, finances and inventory below,
write an honest feasibility report for a first-time entrepreneur in Rwanda.
Return ONLY a JSON object with these keys:
{"verdict": "go" | "caution" | "rethink", "score": integer 1-10, "summary": string (3-5 sentences),
 "strengths": [string], "weaknesses": [string], "key_numbers": [string], "recommendations": [string]}
Write in the language of the idea text.

IDEA AND SECTIONS:
{{idea}}
{{extra}}$p$)
  ) AS v(name, prompt_type, content)
 WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions p WHERE p.prompt_type = v.prompt_type);
