-- get_active_ai_config also returns the active embedding model, so chat can
-- search the knowledge base with the same model the research worker used.
-- Run order: 18 (replaces the function from 011). Safe to re-run.

CREATE OR REPLACE FUNCTION public.get_active_ai_config(p_prompt_type TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'model', (SELECT jsonb_build_object('id', id, 'model_id', model_id, 'provider', provider,
                                        'embedding_model', embedding_model, 'configuration', configuration)
                FROM public.ai_model_versions WHERE is_active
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
