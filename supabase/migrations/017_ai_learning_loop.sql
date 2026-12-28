-- AI learning loop: feedback → review → test → proposal → admin approval → release,
-- plus knowledge search for the research worker.
-- Run order: 17 (depends on 005, 006, 010)
--
-- Nothing here changes the live AI on its own: a proposal only goes live when a
-- platform admin approves it (admin_review_proposal), and every release can be
-- rolled back (admin_rollback_release).
-- Safe to re-run.

-- ============================================================
-- 1. FEEDBACK on AI answers (👍 / 👎)
-- ============================================================
ALTER TABLE public.ai_feedback
  ADD COLUMN IF NOT EXISTS model_version_id  UUID REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS prompt_version_id UUID REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ NOT NULL DEFAULT now();

-- One rating per user per answer (changing your mind updates it)
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_feedback_user_message ON public.ai_feedback(user_id, message_id)
  WHERE message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ai_feedback_prompt ON public.ai_feedback(prompt_version_id, rating, created_at DESC);

-- Rated answers must be the user's own; versions are copied from the message
-- (never trusted from the client).
CREATE OR REPLACE FUNCTION public.fill_ai_feedback()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m RECORD;
BEGIN
  IF NEW.message_id IS NOT NULL THEN
    SELECT msg.role, msg.metadata, c.user_id INTO m
      FROM public.ai_messages msg JOIN public.ai_conversations c ON c.id = msg.conversation_id
     WHERE msg.id = NEW.message_id;
    IF m.user_id IS NULL OR m.user_id IS DISTINCT FROM NEW.user_id OR m.role <> 'assistant' THEN
      RAISE EXCEPTION 'You can only rate answers in your own chats' USING ERRCODE = '42501';
    END IF;
    NEW.model_version_id  := NULLIF(m.metadata->>'model_version_id', '')::uuid;
    NEW.prompt_version_id := NULLIF(m.metadata->>'prompt_version_id', '')::uuid;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_feedback_fill ON public.ai_feedback;
CREATE TRIGGER ai_feedback_fill BEFORE INSERT OR UPDATE ON public.ai_feedback
  FOR EACH ROW EXECUTE FUNCTION public.fill_ai_feedback();

-- Explicit WITH CHECK so users can only write feedback as themselves
DROP POLICY IF EXISTS "feedback_own" ON public.ai_feedback;
CREATE POLICY "feedback_own" ON public.ai_feedback
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ============================================================
-- 2–4. PROPOSALS and EVALUATIONS
-- ============================================================
ALTER TABLE public.ai_update_proposals
  ADD COLUMN IF NOT EXISTS prompt_type   TEXT,
  ADD COLUMN IF NOT EXISTS title         TEXT,
  ADD COLUMN IF NOT EXISTS summary       TEXT,
  ADD COLUMN IF NOT EXISTS origin        TEXT NOT NULL DEFAULT 'auto' CHECK (origin IN ('auto', 'manual')),
  ADD COLUMN IF NOT EXISTS feedback_ids  UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS reviewed_at   TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_proposals_status ON public.ai_update_proposals(status, created_at DESC);

DROP TRIGGER IF EXISTS ai_update_proposals_updated_at ON public.ai_update_proposals;
CREATE TRIGGER ai_update_proposals_updated_at BEFORE UPDATE ON public.ai_update_proposals
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- 5. RELEASES: prompt releases are recorded too, and can be rolled back
-- ============================================================
ALTER TABLE public.ai_release_history
  ADD COLUMN IF NOT EXISTS prompt_version_id          UUID REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS previous_prompt_version_id UUID REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS proposal_id                UUID REFERENCES public.ai_update_proposals(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS released_by                UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- Approve (applies the change) or reject a proposal, atomically.
CREATE OR REPLACE FUNCTION public.admin_review_proposal(p_proposal_id UUID, p_decision TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p          public.ai_update_proposals;
  v_new      UUID;
  v_type     TEXT;
  v_previous UUID;
  v_release  UUID;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO p FROM public.ai_update_proposals WHERE id = p_proposal_id FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Proposal not found'; END IF;
  IF p.status <> 'PENDING' THEN RAISE EXCEPTION 'This proposal was already %', lower(p.status); END IF;

  INSERT INTO public.ai_update_approvals (proposal_id, reviewed_by, decision, reason)
  VALUES (p.id, auth.uid(), p_decision, p_reason);

  UPDATE public.ai_update_proposals SET status = p_decision, reviewed_at = now() WHERE id = p.id;

  IF p_decision = 'APPROVED' AND p.proposal_type = 'prompt' THEN
    v_new := NULLIF(p.proposed_version->>'prompt_version_id', '')::uuid;
    SELECT prompt_type INTO v_type FROM public.ai_prompt_versions WHERE id = v_new;
    IF v_type IS NULL THEN RAISE EXCEPTION 'The proposed prompt version no longer exists'; END IF;

    SELECT id INTO v_previous FROM public.ai_prompt_versions
     WHERE prompt_type = v_type AND is_active AND id <> v_new
     ORDER BY activated_at DESC NULLS LAST LIMIT 1;

    UPDATE public.ai_prompt_versions SET is_active = false WHERE prompt_type = v_type AND is_active AND id <> v_new;
    UPDATE public.ai_prompt_versions SET is_active = true, activated_at = now() WHERE id = v_new;

    INSERT INTO public.ai_release_history
      (release_name, prompt_version_id, previous_prompt_version_id, proposal_id, released_by, notes)
    VALUES (COALESCE(p.title, 'Prompt update'), v_new, v_previous, p.id, auth.uid(),
            COALESCE('Approved proposal. ' || p_reason, 'Approved proposal.'))
    RETURNING id INTO v_release;
  END IF;

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.proposal.' || lower(p_decision), p.id::text, 'ai_update_proposal',
          jsonb_build_object('reason', p_reason, 'release_id', v_release));

  RETURN jsonb_build_object('release_id', v_release);
END;
$$;

-- Roll back a release: re-activate the version that was live before it.
CREATE OR REPLACE FUNCTION public.admin_rollback_release(p_release_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r      public.ai_release_history;
  v_type TEXT;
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
    UPDATE public.ai_model_versions SET is_active = false, deactivated_at = now() WHERE is_active;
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

REVOKE ALL ON FUNCTION public.admin_review_proposal(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_rollback_release(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_proposal(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_rollback_release(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.fill_ai_feedback() FROM PUBLIC, anon, authenticated;

-- ============================================================
-- 6. KNOWLEDGE SEARCH (research worker output)
-- ============================================================
-- Runs as the caller (SECURITY INVOKER), so RLS limits users to chunks of
-- approved, non-quarantined documents. Only chunks embedded with the same
-- embedding model are compared (vectors from different models don't mix).
CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
  p_embedding       TEXT,
  p_embedding_model TEXT,
  p_match_count     INTEGER DEFAULT 4,
  p_min_similarity  DOUBLE PRECISION DEFAULT 0.55
)
RETURNS TABLE (id UUID, document_id UUID, content TEXT, similarity DOUBLE PRECISION, title TEXT, url TEXT, source_name TEXT)
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT k.id, k.document_id, k.content,
         1 - (k.embedding <=> p_embedding::vector) AS similarity,
         d.title, d.url, s.name
    FROM public.knowledge_chunks k
    JOIN public.research_documents d ON d.id = k.document_id
    LEFT JOIN public.research_sources s ON s.id = d.source_id
   WHERE k.embedding IS NOT NULL
     AND k.metadata->>'embedding_model' = p_embedding_model
     AND 1 - (k.embedding <=> p_embedding::vector) >= p_min_similarity
   ORDER BY k.embedding <=> p_embedding::vector
   LIMIT LEAST(GREATEST(p_match_count, 1), 10);
$$;

REVOKE ALL ON FUNCTION public.match_knowledge_chunks(TEXT, TEXT, INTEGER, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_knowledge_chunks(TEXT, TEXT, INTEGER, DOUBLE PRECISION) TO authenticated;

-- ============================================================
-- PROMPTS (v1) used by the review job — editable in Admin → AI
-- ============================================================
INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT v.name, v.prompt_type, v.content, v.variables::jsonb, true, now()
  FROM (VALUES
  ('Prompt reviewer v1', 'ai_prompt_reviewer', $p$You improve the system prompt of BizMind, an AI business advisor for entrepreneurs in Rwanda.
Below is the CURRENT PROMPT and answers that users rated badly (with their comments when given).
Find the patterns behind the bad ratings and write an improved prompt that fixes them while keeping everything that works.
Keep every {{placeholder}} from the current prompt exactly as it is (for example {{user_name}} and {{context}}).
Return ONLY a JSON object:
{"title": string (short name of the change), "summary": string (2-3 sentences for the admin),
 "improvements": [string], "risks": [string], "new_prompt": string (the full improved prompt)}

CURRENT PROMPT:
{{current_prompt}}

BADLY RATED ANSWERS:
{{feedback}}$p$, '["current_prompt", "feedback"]'),
  ('Answer judge v1', 'ai_answer_judge', $p$You are a strict judge of answers from a business advisor for entrepreneurs in Rwanda.
For each question you get answer A and answer B. Score each from 1 to 10 for: correct and realistic for Rwanda (RWF, local rules),
practical and specific, clear and well organised, and right length. Do not prefer an answer just because it is longer.
Return ONLY a JSON object: {"scores": [{"a": number, "b": number, "reason": string}]} with one entry per question, in order.

{{pairs}}$p$, '["pairs"]')
  ) AS v(name, prompt_type, content, variables)
 WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions p WHERE p.prompt_type = v.prompt_type);
