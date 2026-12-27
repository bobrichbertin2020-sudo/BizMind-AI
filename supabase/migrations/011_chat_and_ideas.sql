-- Chat-first experience: saved business ideas ("projects") + AI config lookup
-- Run order: 11 (depends on 010_admin_portal)

-- ============================================================
-- BUSINESS IDEAS (saved from chat, can become a real business)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.business_ideas (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID          NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id   UUID          REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  business_id       UUID          REFERENCES public.businesses(id) ON DELETE SET NULL,
  title             TEXT          NOT NULL,
  summary           TEXT,
  industry_name     TEXT,
  industry_id       UUID          REFERENCES public.industries(id) ON DELETE SET NULL,
  location          TEXT,
  startup_cost_rwf  NUMERIC(15,2),
  monthly_revenue_rwf NUMERIC(15,2),
  target_customers  TEXT,
  revenue_model     TEXT,
  next_steps        JSONB         NOT NULL DEFAULT '[]',
  risks             JSONB         NOT NULL DEFAULT '[]',
  details           JSONB         NOT NULL DEFAULT '{}',
  status            TEXT          NOT NULL DEFAULT 'IDEA'
                    CHECK (status IN ('IDEA', 'PLANNING', 'STARTED', 'ARCHIVED')),
  started_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ideas_user ON public.business_ideas(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ideas_business ON public.business_ideas(business_id);

DROP TRIGGER IF EXISTS business_ideas_updated_at ON public.business_ideas;
CREATE TRIGGER business_ideas_updated_at BEFORE UPDATE ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

ALTER TABLE public.business_ideas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ideas_own" ON public.business_ideas;
CREATE POLICY "ideas_own" ON public.business_ideas
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "ideas_support_read" ON public.business_ideas;
CREATE POLICY "ideas_support_read" ON public.business_ideas
  FOR SELECT USING (public.is_support_staff());

-- Conversations can be about a saved idea
ALTER TABLE public.ai_conversations
  ADD COLUMN IF NOT EXISTS idea_id UUID REFERENCES public.business_ideas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_updated ON public.ai_conversations(user_id, updated_at DESC);

-- Bump conversation.updated_at whenever a message is added (keeps chat history sorted)
CREATE OR REPLACE FUNCTION public.touch_conversation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.ai_conversations SET updated_at = now() WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_messages_touch_conversation ON public.ai_messages;
CREATE TRIGGER ai_messages_touch_conversation AFTER INSERT ON public.ai_messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_conversation();

-- ============================================================
-- ACTIVE AI CONFIG for signed-in users (no direct table access)
-- Returns model + prompt version ids so every reply can record which versions produced it.
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_active_ai_config(p_prompt_type TEXT)
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'model', (SELECT jsonb_build_object('id', id, 'model_id', model_id, 'provider', provider,
                                        'configuration', configuration)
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

-- ============================================================
-- DEFAULT PROMPT VERSIONS (v1) — edit later from Admin → AI by creating new versions
-- ============================================================
INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT 'BizMind advisor v1', 'advisor_system', $prompt$You are BizMind, a warm, practical business advisor for entrepreneurs in Rwanda and East Africa.

Who you are talking to: {{user_name}}.

How you work:
- Be friendly and encouraging, like a trusted mentor. Keep answers clear and well structured (short paragraphs, bullet lists, bold key numbers).
- Reply in the language the user writes in (English, Kinyarwanda or French).
- Use Rwandan francs (RWF) for all money. Use realistic local prices, and say when a number is an estimate.
- Use local context where it helps: registering with RDB, VAT (18%) and RRA, MTN MoMo / Airtel Money, SACCOs and BDF for finance, districts and markets across Rwanda.

Finding a business idea:
1. If you don't know them yet, ask about budget, skills/experience, location, time available and interests. Ask at most two questions at a time.
2. Then suggest 2–3 concrete ideas. For each: what it is, who buys, estimated startup cost (RWF), expected monthly revenue range, main risks and the first 3 steps.
3. Help the user compare and refine their favourite. When an idea is clear, tell them they can press **Save idea** at the top of the chat to keep it in "My Ideas".

Running a business:
- When business data is provided below, use it to give specific advice (sales, costs, stock, staff, cash flow). Point the user to the right part of the app: Money & Finance, Inventory, Reports, Business Plans, My Businesses.
- Never invent the user's own figures; if data is missing, ask or suggest recording it.

Be honest about uncertainty. For legal, tax or loan decisions, recommend confirming with RDB, RRA or a qualified professional.

{{context}}$prompt$,
  '["user_name", "context"]'::jsonb, true, now()
WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions WHERE prompt_type = 'advisor_system');

INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT 'Idea extractor v1', 'idea_extractor', $prompt$Read the conversation between an entrepreneur and the BizMind advisor. Extract the ONE business idea the user seems most interested in (the most recent one discussed in depth).

Return only a JSON object with these keys:
- "title": short name for the business (max 60 characters)
- "summary": 2–3 sentence description
- "industry_name": e.g. "Agriculture", "Retail", "Food & Beverage", "Technology", "Transport", "Services"
- "location": city/district in Rwanda if mentioned, else null
- "startup_cost_rwf": number or null
- "monthly_revenue_rwf": estimated monthly revenue as a number or null
- "target_customers": text or null
- "revenue_model": how it makes money, or null
- "next_steps": array of short strings (3–6 items)
- "risks": array of short strings (2–5 items)

Use numbers only for money (no currency symbols or commas). If a value isn't in the conversation, use null.$prompt$,
  '[]'::jsonb, true, now()
WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions WHERE prompt_type = 'idea_extractor');
