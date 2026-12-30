-- ============================================================
-- 035: Advanced slot → Gemini 3.5 Flash-Lite (stand-in while OpenAI has no credits)
--   OpenAI answers "no credits", so every advanced question first waited for that
--   refusal and then fell back to Gemini. Stronger Gemini models were tested on
--   2026-12-30 on the free plan: 3.5/3.6/3.7 Flash took 14–170 s before the first
--   words, 3.8 Flash was "busy", 2.5 Pro is retired, 3.1 Pro has no free quota.
--   So the advanced slot uses the fast Flash-Lite model, with room for longer answers.
--   New versioned record + activation + release history. To go back to OpenAI after
--   adding credits: Admin → AI → activate "OpenAI GPT-5.4 mini — advanced analysis".
--   Safe to re-run: does nothing if the version already exists.
-- ============================================================

DO $$
DECLARE
  v_new      UUID;
  v_previous UUID;
  v_name     CONSTANT TEXT := 'Gemini 3.5 Flash-Lite — advanced stand-in (no OpenAI credits)';
BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_model_versions WHERE version_name = v_name) THEN
    RETURN;
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
   WHERE is_active AND tier = 'advanced' ORDER BY activated_at DESC NULLS LAST LIMIT 1;

  INSERT INTO public.ai_model_versions
    (version_name, provider, model_id, embedding_model, configuration, is_active, tier, notes)
  VALUES (
    v_name, 'gemini', 'gemini-3.5-flash-lite', 'gemini-embedding-001',
    '{"max_tokens": 4096}'::jsonb, false, 'advanced',
    'Stand-in while OpenAI has no credits; stronger Gemini models were too slow on the free plan (migration 035).'
  )
  RETURNING id INTO v_new;

  UPDATE public.ai_model_versions
     SET is_active = false, deactivated_at = now()
   WHERE is_active AND tier = 'advanced' AND id <> v_new;

  UPDATE public.ai_model_versions
     SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = v_new;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES (v_name, v_new, v_previous,
          'OpenAI has no credits: advanced slot uses Gemini 3.5 Flash-Lite so hard questions stop waiting for OpenAI to refuse (migration 035).');
END $$;
