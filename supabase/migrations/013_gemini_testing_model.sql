-- Gemini (free tier) as the active AI model while the platform is being tested.
-- Run order: 13 (depends on 006, 010)
--
-- Creates a versioned model record and activates it, recording the switch in
-- ai_release_history. The API key is NOT stored here: it comes from the
-- GEMINI_API_KEY server env var. To go back to OpenAI later, activate an OpenAI
-- version in Admin → AI (one click; rollback is recorded the same way).
--
-- Safe to re-run: does nothing if the version already exists, so a later switch
-- made in the admin portal is never overridden.

DO $$
DECLARE
  v_new      UUID;
  v_previous UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM public.ai_model_versions WHERE version_name = 'Gemini 3.8 Flash — testing (free tier)') THEN
    RETURN;
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
   WHERE is_active ORDER BY activated_at DESC NULLS LAST LIMIT 1;

  INSERT INTO public.ai_model_versions
    (version_name, provider, model_id, embedding_model, configuration, is_active, notes)
  VALUES (
    'Gemini 3.8 Flash — testing (free tier)',
    'gemini',
    'gemini-3.8-flash',
    'gemini-embedding-001',
    -- No temperature: Google recommends the default for Gemini 3 models.
    '{"max_tokens": 2048, "reasoning_effort": "low", "transcription_model": "gemini-3.8-flash"}'::jsonb,
    false,
    'Free-tier Gemini for testing while OpenAI credits are not funded. Switch back to an OpenAI version before launch.'
  )
  RETURNING id INTO v_new;

  UPDATE public.ai_model_versions
     SET is_active = false, deactivated_at = now()
   WHERE is_active AND id <> v_new;

  UPDATE public.ai_model_versions
     SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = v_new;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES ('Gemini 3.8 Flash — testing (free tier)', v_new, v_previous,
          'Switched to Gemini free tier for testing (migration 013).');
END $$;
