-- AI versioning, evaluation, and update management
-- Run order: 6 (depends on 002)

CREATE TABLE IF NOT EXISTS public.ai_model_versions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  version_name    TEXT         NOT NULL,
  provider        TEXT         NOT NULL DEFAULT 'openai',
  model_id        TEXT         NOT NULL,
  embedding_model TEXT         NOT NULL DEFAULT 'text-embedding-3-small',
  configuration   JSONB        NOT NULL DEFAULT '{}',
  is_active       BOOLEAN      NOT NULL DEFAULT false,
  activated_at    TIMESTAMPTZ,
  deactivated_at  TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_prompt_versions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT         NOT NULL,
  prompt_type     TEXT         NOT NULL,
  content         TEXT         NOT NULL,
  variables       JSONB        NOT NULL DEFAULT '[]',
  is_active       BOOLEAN      NOT NULL DEFAULT false,
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  activated_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prompts_active ON public.ai_prompt_versions(is_active, prompt_type);

CREATE TABLE IF NOT EXISTS public.ai_evaluation_runs (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  prompt_version_id UUID       REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  eval_type       TEXT         NOT NULL,
  config          JSONB        NOT NULL DEFAULT '{}',
  results         JSONB        NOT NULL DEFAULT '{}',
  score           NUMERIC(5,4),
  passed          BOOLEAN,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_update_proposals (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_type   TEXT         NOT NULL,
  current_version JSONB        NOT NULL DEFAULT '{}',
  proposed_version JSONB       NOT NULL DEFAULT '{}',
  improvements    TEXT[],
  risks           TEXT[],
  eval_run_id     UUID         REFERENCES public.ai_evaluation_runs(id) ON DELETE SET NULL,
  status          TEXT         NOT NULL DEFAULT 'PENDING',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_update_approvals (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id     UUID         NOT NULL REFERENCES public.ai_update_proposals(id) ON DELETE CASCADE,
  reviewed_by     UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  decision        TEXT         NOT NULL,
  reason          TEXT,
  reviewed_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_release_history (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  release_name    TEXT         NOT NULL,
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  previous_version_id UUID     REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  approval_id     UUID         REFERENCES public.ai_update_approvals(id) ON DELETE SET NULL,
  rollback_available BOOLEAN   NOT NULL DEFAULT true,
  rolled_back_at  TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- AI conversations
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id     UUID         REFERENCES public.businesses(id) ON DELETE SET NULL,
  title           TEXT,
  context         JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_user ON public.ai_conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_business ON public.ai_conversations(business_id);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID         NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role            TEXT         NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content         TEXT         NOT NULL,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.ai_messages(conversation_id);

CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id      UUID         REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  rating          SMALLINT     CHECK (rating BETWEEN 1 AND 5),
  feedback_type   TEXT,
  comment         TEXT,
  is_anonymous    BOOLEAN      NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_recommendations (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id     UUID         REFERENCES public.businesses(id) ON DELETE SET NULL,
  rec_type        TEXT         NOT NULL,
  title           TEXT         NOT NULL,
  content         TEXT         NOT NULL,
  evidence        JSONB        NOT NULL DEFAULT '[]',
  confidence      NUMERIC(3,2) NOT NULL DEFAULT 0.5,
  acted_upon      BOOLEAN,
  outcome_notes   TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recs_user ON public.ai_recommendations(user_id);
CREATE INDEX IF NOT EXISTS idx_recs_business ON public.ai_recommendations(business_id);

CREATE TRIGGER ai_conversations_updated_at BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TRIGGER ai_proposals_updated_at BEFORE UPDATE ON public.ai_update_proposals
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
