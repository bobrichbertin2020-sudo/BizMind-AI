-- Two AI slots ("tiers"), each with its own versioned, rollback-able active model:
--   advanced → big business analysis (OpenAI)      standard → everyday/simple tasks (Gemini)
-- Plus ai_usage_log: which slot/provider answered, backups used, and the daily advanced limit.
-- Run order: 21. Safe to re-run.

-- ============================================================
-- 1. TIER on model versions (part of the immutable record)
-- ============================================================
ALTER TABLE public.ai_model_versions
  ADD COLUMN IF NOT EXISTS tier TEXT NOT NULL DEFAULT 'standard';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_model_versions_tier_check') THEN
    ALTER TABLE public.ai_model_versions
      ADD CONSTRAINT ai_model_versions_tier_check CHECK (tier IN ('standard', 'advanced'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_ai_model_versions_active_tier ON public.ai_model_versions(tier) WHERE is_active;

CREATE OR REPLACE FUNCTION public.guard_ai_version_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ai_model_versions' THEN
    IF NEW.version_name IS DISTINCT FROM OLD.version_name
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.model_id IS DISTINCT FROM OLD.model_id
       OR NEW.embedding_model IS DISTINCT FROM OLD.embedding_model
       OR NEW.configuration IS DISTINCT FROM OLD.configuration
       OR NEW.tier IS DISTINCT FROM OLD.tier THEN
      RAISE EXCEPTION 'Model versions are immutable; create a new version instead';
    END IF;
  ELSE
    IF NEW.name IS DISTINCT FROM OLD.name
       OR NEW.prompt_type IS DISTINCT FROM OLD.prompt_type
       OR NEW.content IS DISTINCT FROM OLD.content
       OR NEW.variables IS DISTINCT FROM OLD.variables THEN
      RAISE EXCEPTION 'Prompt versions are immutable; create a new version instead';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ============================================================
-- 2. Activation and rollback work per tier (one active model per slot)
-- ============================================================
CREATE OR REPLACE FUNCTION public.admin_activate_model_version(p_version_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_previous UUID;
  v_name     TEXT;
  v_tier     TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT version_name, tier INTO v_name, v_tier FROM public.ai_model_versions WHERE id = p_version_id;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Model version not found';
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
   WHERE is_active AND tier = v_tier AND id <> p_version_id
   ORDER BY activated_at DESC NULLS LAST LIMIT 1;

  UPDATE public.ai_model_versions SET is_active = false, deactivated_at = now()
   WHERE is_active AND tier = v_tier AND id <> p_version_id;

  UPDATE public.ai_model_versions SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = p_version_id;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes, released_by)
  VALUES (v_name, p_version_id, v_previous, p_notes, auth.uid());

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.model.activate', p_version_id::text, 'ai_model_version',
          jsonb_build_object('previous_version_id', v_previous, 'tier', v_tier, 'notes', p_notes));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_rollback_release(p_release_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r      public.ai_release_history;
  v_type TEXT;
  v_tier TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.ai_release_history WHERE id = p_release_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Release not found'; END IF;
  IF r.rolled_back_at IS NOT NULL THEN RAISE EXCEPTION 'Already rolled back'; END IF;
  IF NOT r.rollback_available THEN RAISE EXCEPTION 'This release cannot be rolled back'; END IF;

  IF r.prompt_version_id IS NOT NULL THEN
    IF r.previous_prompt_version_id IS NULL THEN RAISE EXCEPTION 'No earlier prompt to go back to'; END IF;
    SELECT prompt_type INTO v_type FROM public.ai_prompt_versions WHERE id = r.previous_prompt_version_id;
    UPDATE public.ai_prompt_versions SET is_active = false WHERE prompt_type = v_type AND is_active;
    UPDATE public.ai_prompt_versions SET is_active = true, activated_at = now() WHERE id = r.previous_prompt_version_id;
  ELSIF r.model_version_id IS NOT NULL THEN
    IF r.previous_version_id IS NULL THEN RAISE EXCEPTION 'No earlier model to go back to'; END IF;
    SELECT tier INTO v_tier FROM public.ai_model_versions WHERE id = r.model_version_id;
    UPDATE public.ai_model_versions SET is_active = false, deactivated_at = now()
     WHERE is_active AND tier = COALESCE(v_tier, 'standard');
    UPDATE public.ai_model_versions SET is_active = true, activated_at = now(), deactivated_at = NULL
     WHERE id = r.previous_version_id;
  ELSE
    RAISE EXCEPTION 'Nothing to roll back';
  END IF;

  UPDATE public.ai_release_history SET rolled_back_at = now() WHERE id = r.id;

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.release.rollback', r.id::text, 'ai_release', jsonb_build_object('release_name', r.release_name));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_activate_model_version(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_rollback_release(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_activate_model_version(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rollback_release(UUID) TO authenticated;

-- ============================================================
-- 3. Config for the app: 'model' = standard slot (also embeddings/voice), 'advanced' = advanced slot
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_active_ai_config(p_prompt_type TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'model', (SELECT jsonb_build_object('id', id, 'model_id', model_id, 'provider', provider, 'tier', tier,
                                        'embedding_model', embedding_model, 'configuration', configuration)
                FROM public.ai_model_versions WHERE is_active AND tier = 'standard'
               ORDER BY activated_at DESC NULLS LAST LIMIT 1),
    'advanced', (SELECT jsonb_build_object('id', id, 'model_id', model_id, 'provider', provider, 'tier', tier,
                                           'embedding_model', embedding_model, 'configuration', configuration)
                   FROM public.ai_model_versions WHERE is_active AND tier = 'advanced'
                  ORDER BY activated_at DESC NULLS LAST LIMIT 1),
    'prompt', (SELECT jsonb_build_object('id', id, 'content', content)
                 FROM public.ai_prompt_versions
                WHERE is_active AND prompt_type = p_prompt_type
                ORDER BY activated_at DESC NULLS LAST LIMIT 1)
  )
  WHERE auth.uid() IS NOT NULL;
$$;

REVOKE ALL ON FUNCTION public.get_active_ai_config(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_ai_config(TEXT) TO authenticated;

-- ============================================================
-- 4. Usage log (who used which slot; powers the daily limit and the admin summary)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.ai_usage_log (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        REFERENCES auth.users(id) ON DELETE CASCADE, -- NULL for background jobs
  task             TEXT        NOT NULL,
  requested_tier   TEXT        NOT NULL CHECK (requested_tier IN ('standard', 'advanced')),
  used_tier        TEXT        CHECK (used_tier IN ('standard', 'advanced')),  -- NULL = every provider failed
  provider         TEXT,
  model_id         TEXT,
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  fell_back        BOOLEAN     NOT NULL DEFAULT false, -- the first choice failed and the other provider answered
  limited          BOOLEAN     NOT NULL DEFAULT false, -- advanced was wanted but the daily limit was reached
  error            TEXT,
  latency_ms       INTEGER,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_day ON public.ai_usage_log(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON public.ai_usage_log(created_at DESC);

ALTER TABLE public.ai_usage_log ENABLE ROW LEVEL SECURITY;

-- Users see their own rows (needed to count today's advanced answers); staff see all.
DROP POLICY IF EXISTS "ai_usage_read" ON public.ai_usage_log;
CREATE POLICY "ai_usage_read" ON public.ai_usage_log
  FOR SELECT USING (user_id = auth.uid() OR public.is_staff());

-- The server writes rows as the signed-in user; nobody can write rows for someone else.
-- No UPDATE/DELETE policies: the log can't be edited.
DROP POLICY IF EXISTS "ai_usage_insert_own" ON public.ai_usage_log;
CREATE POLICY "ai_usage_insert_own" ON public.ai_usage_log
  FOR INSERT WITH CHECK (user_id = auth.uid());

-- ============================================================
-- 5. Seed the advanced slot: OpenAI GPT-5.4 mini
-- ============================================================
DO $$
DECLARE
  v_new UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_model_versions WHERE version_name = 'OpenAI GPT-5.4 mini — advanced analysis') THEN
    RETURN;
  END IF;

  INSERT INTO public.ai_model_versions
    (version_name, provider, model_id, embedding_model, configuration, is_active, tier, notes)
  VALUES (
    'OpenAI GPT-5.4 mini — advanced analysis',
    'openai',
    'gpt-5.4-mini',
    'text-embedding-3-small',
    '{"max_tokens": 4096, "reasoning_effort": "low"}'::jsonb,
    false,
    'advanced',
    'Big business analysis: plans, forecasts, market and finance sections. Falls back to the standard (Gemini) slot when OpenAI is unavailable.'
  )
  RETURNING id INTO v_new;

  UPDATE public.ai_model_versions SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = v_new;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES ('OpenAI GPT-5.4 mini — advanced analysis', v_new, NULL,
          'Advanced slot created (migration 021). Gemini stays in the standard slot.');
END $$;
