-- Switch the testing model to Gemini 3.5 Flash-Lite.
-- Run order: 14 (depends on 013)
--
-- Gemini 3.8 Flash on the free tier answered in 2+ minutes in testing (2026-12-27);
-- 3.5 Flash-Lite answered in ~2s. New versioned record + activation, recorded in
-- ai_release_history. Safe to re-run: does nothing if the version already exists.

DO $$
DECLARE
  v_new      UUID;
  v_previous UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_model_versions WHERE version_name = 'Gemini 3.5 Flash-Lite — testing (free tier)') THEN
    RETURN;
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
   WHERE is_active ORDER BY activated_at DESC NULLS LAST LIMIT 1;

  INSERT INTO public.ai_model_versions
    (version_name, provider, model_id, embedding_model, configuration, is_active, notes)
  VALUES (
    'Gemini 3.5 Flash-Lite — testing (free tier)',
    'gemini',
    'gemini-3.5-flash-lite',
    'gemini-embedding-001',
    '{"max_tokens": 2048, "transcription_model": "gemini-3.5-flash-lite"}'::jsonb,
    false,
    'Faster free-tier model for testing (3.8 Flash was too slow). Switch to an OpenAI version before launch.'
  )
  RETURNING id INTO v_new;

  UPDATE public.ai_model_versions
     SET is_active = false, deactivated_at = now()
   WHERE is_active AND id <> v_new;

  UPDATE public.ai_model_versions
     SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = v_new;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES ('Gemini 3.5 Flash-Lite — testing (free tier)', v_new, v_previous,
          'Gemini 3.8 Flash too slow on free tier; switched to 3.5 Flash-Lite (migration 014).');
END $$;
