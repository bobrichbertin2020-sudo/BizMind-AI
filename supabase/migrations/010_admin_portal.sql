-- Admin portal: staff roles, account suspension, admin RLS, admin RPCs
-- Run order: 10 (depends on 001-009)
--
-- Security fixes included here:
--   * Users could change their own `role` via the profiles_own_update policy
--     (self-promotion to PLATFORM_ADMIN). A trigger now blocks role/suspension
--     changes unless the caller is a platform admin.
--   * Research, AI-config, webhook and country_settings tables had RLS disabled,
--     which exposed them to any client holding the anon key.

-- ============================================================
-- PROFILES: suspension columns
-- ============================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_suspended     BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_profiles_suspended ON public.profiles(is_suspended) WHERE is_suspended;

-- ============================================================
-- ROLE HELPERS
-- ============================================================
CREATE OR REPLACE FUNCTION public.has_any_role(roles public.user_role[], uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = uid AND role = ANY(roles) AND NOT is_suspended
  );
$$;

-- Any staff member (can open the admin portal)
CREATE OR REPLACE FUNCTION public.is_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','RESEARCH_ADMIN','SUPPORT_AGENT']::public.user_role[], uid);
$$;

-- Platform admin or research admin
CREATE OR REPLACE FUNCTION public.is_research_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','RESEARCH_ADMIN']::public.user_role[], uid);
$$;

-- Platform admin or support agent
CREATE OR REPLACE FUNCTION public.is_support_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','SUPPORT_AGENT']::public.user_role[], uid);
$$;

-- Suspended admins lose admin rights too
CREATE OR REPLACE FUNCTION public.is_platform_admin(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN']::public.user_role[], uid);
$$;

-- ============================================================
-- PROFILES: block privilege escalation
-- ============================================================
-- auth.uid() IS NULL means SQL editor / service role / signup trigger: allowed.
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'INDIVIDUAL_USER';
    NEW.is_suspended := false;
    NEW.suspended_at := NULL;
    NEW.suspended_reason := NULL;
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
     OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason THEN
    RAISE EXCEPTION 'Only platform admins can change roles or suspension status'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_privileges ON public.profiles;
CREATE TRIGGER profiles_guard_privileges
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileges();

DROP POLICY IF EXISTS "profiles_own_read" ON public.profiles;
CREATE POLICY "profiles_own_read" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update" ON public.profiles
  FOR UPDATE USING (public.is_platform_admin());

-- ============================================================
-- SUPPORT READ ACCESS (organizations, businesses, billing)
-- ============================================================
DROP POLICY IF EXISTS "orgs_support_read" ON public.organizations;
CREATE POLICY "orgs_support_read" ON public.organizations
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "org_members_support_read" ON public.organization_members;
CREATE POLICY "org_members_support_read" ON public.organization_members
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "businesses_support_read" ON public.businesses;
CREATE POLICY "businesses_support_read" ON public.businesses
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "subscriptions_support_read" ON public.subscriptions;
CREATE POLICY "subscriptions_support_read" ON public.subscriptions
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "payments_support_read" ON public.payments;
CREATE POLICY "payments_support_read" ON public.payments
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "payments_admin_update" ON public.payments;
CREATE POLICY "payments_admin_update" ON public.payments
  FOR UPDATE USING (public.is_platform_admin());

DROP POLICY IF EXISTS "invoices_support_read" ON public.invoices;
CREATE POLICY "invoices_support_read" ON public.invoices
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "ai_feedback_admin_read" ON public.ai_feedback;
CREATE POLICY "ai_feedback_admin_read" ON public.ai_feedback
  FOR SELECT USING (public.is_platform_admin());

-- ============================================================
-- REFERENCE DATA: admin write
-- ============================================================
DROP POLICY IF EXISTS "countries_admin_write" ON public.countries;
CREATE POLICY "countries_admin_write" ON public.countries
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "cities_admin_write" ON public.cities;
CREATE POLICY "cities_admin_write" ON public.cities
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "industries_admin_write" ON public.industries;
CREATE POLICY "industries_admin_write" ON public.industries
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "plans_staff_read" ON public.subscription_plans;
CREATE POLICY "plans_staff_read" ON public.subscription_plans
  FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "plans_admin_write" ON public.subscription_plans;
CREATE POLICY "plans_admin_write" ON public.subscription_plans
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

ALTER TABLE public.country_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "country_settings_public_read" ON public.country_settings;
CREATE POLICY "country_settings_public_read" ON public.country_settings
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "country_settings_admin_write" ON public.country_settings;
CREATE POLICY "country_settings_admin_write" ON public.country_settings
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- ============================================================
-- PAYMENT WEBHOOK EVENTS (written by the server with the service role)
-- ============================================================
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "webhooks_admin_read" ON public.payment_webhook_events;
CREATE POLICY "webhooks_admin_read" ON public.payment_webhook_events
  FOR SELECT USING (public.is_platform_admin());

-- ============================================================
-- RESEARCH & KNOWLEDGE
-- ============================================================
ALTER TABLE public.research_sources   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_jobs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_insights    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "research_sources_staff" ON public.research_sources;
CREATE POLICY "research_sources_staff" ON public.research_sources
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "research_jobs_staff" ON public.research_jobs;
CREATE POLICY "research_jobs_staff" ON public.research_jobs
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "research_documents_staff" ON public.research_documents;
CREATE POLICY "research_documents_staff" ON public.research_documents
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "knowledge_chunks_staff" ON public.knowledge_chunks;
CREATE POLICY "knowledge_chunks_staff" ON public.knowledge_chunks
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

-- Signed-in users may read chunks only from approved, non-quarantined documents
DROP POLICY IF EXISTS "knowledge_chunks_approved_read" ON public.knowledge_chunks;
CREATE POLICY "knowledge_chunks_approved_read" ON public.knowledge_chunks
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.research_documents d
      WHERE d.id = document_id AND d.is_approved AND NOT d.is_quarantined
    )
  );

DROP POLICY IF EXISTS "market_insights_read" ON public.market_insights;
CREATE POLICY "market_insights_read" ON public.market_insights
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "market_insights_staff_write" ON public.market_insights;
CREATE POLICY "market_insights_staff_write" ON public.market_insights
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP TRIGGER IF EXISTS research_sources_updated_at ON public.research_sources;
CREATE TRIGGER research_sources_updated_at BEFORE UPDATE ON public.research_sources
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
DROP TRIGGER IF EXISTS market_insights_updated_at ON public.market_insights;
CREATE TRIGGER market_insights_updated_at BEFORE UPDATE ON public.market_insights
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- AI CONFIGURATION (platform admin writes, research admin reads)
-- ============================================================
ALTER TABLE public.ai_model_versions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_prompt_versions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_evaluation_runs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_update_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_update_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_release_history  ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_model_versions','ai_prompt_versions','ai_evaluation_runs',
                           'ai_update_proposals','ai_update_approvals','ai_release_history'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.is_research_staff())',
                   t || '_staff_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin())',
                   t || '_admin_write', t);
  END LOOP;
END $$;

-- Model/prompt rows are versioned records: content is never edited in place.
-- Only activation fields may change after insert.
CREATE OR REPLACE FUNCTION public.guard_ai_version_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ai_model_versions' THEN
    IF NEW.version_name IS DISTINCT FROM OLD.version_name
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.model_id IS DISTINCT FROM OLD.model_id
       OR NEW.embedding_model IS DISTINCT FROM OLD.embedding_model
       OR NEW.configuration IS DISTINCT FROM OLD.configuration THEN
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

DROP TRIGGER IF EXISTS ai_model_versions_immutable ON public.ai_model_versions;
CREATE TRIGGER ai_model_versions_immutable BEFORE UPDATE ON public.ai_model_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_version_immutable();

DROP TRIGGER IF EXISTS ai_prompt_versions_immutable ON public.ai_prompt_versions;
CREATE TRIGGER ai_prompt_versions_immutable BEFORE UPDATE ON public.ai_prompt_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_version_immutable();

-- Atomically switch the active model and record the release
CREATE OR REPLACE FUNCTION public.admin_activate_model_version(p_version_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_previous UUID;
  v_name TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT version_name INTO v_name FROM public.ai_model_versions WHERE id = p_version_id;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Model version not found';
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
  WHERE is_active AND id <> p_version_id LIMIT 1;

  UPDATE public.ai_model_versions
     SET is_active = false, deactivated_at = now()
   WHERE is_active AND id <> p_version_id;

  UPDATE public.ai_model_versions
     SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = p_version_id;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES (v_name, p_version_id, v_previous, p_notes);

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.model.activate', p_version_id::text, 'ai_model_version',
          jsonb_build_object('previous_version_id', v_previous, 'notes', p_notes));
END;
$$;

-- Atomically switch the active prompt for one prompt_type
CREATE OR REPLACE FUNCTION public.admin_activate_prompt_version(p_version_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_type TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT prompt_type INTO v_type FROM public.ai_prompt_versions WHERE id = p_version_id;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Prompt version not found';
  END IF;

  UPDATE public.ai_prompt_versions SET is_active = false
   WHERE prompt_type = v_type AND is_active AND id <> p_version_id;

  UPDATE public.ai_prompt_versions SET is_active = true, activated_at = now()
   WHERE id = p_version_id;

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.prompt.activate', p_version_id::text, 'ai_prompt_version',
          jsonb_build_object('prompt_type', v_type));
END;
$$;

-- ============================================================
-- ADMIN ACTIONS: every staff member logs their own actions; platform admins read all
-- ============================================================
DROP POLICY IF EXISTS "admin_actions_admin_only" ON public.admin_actions;
DROP POLICY IF EXISTS "admin_actions_staff_insert" ON public.admin_actions;
CREATE POLICY "admin_actions_staff_insert" ON public.admin_actions
  FOR INSERT WITH CHECK (public.is_staff() AND admin_id = auth.uid());
DROP POLICY IF EXISTS "admin_actions_read" ON public.admin_actions;
CREATE POLICY "admin_actions_read" ON public.admin_actions
  FOR SELECT USING (public.is_platform_admin() OR admin_id = auth.uid());

-- ============================================================
-- ADMIN RPCs
-- ============================================================

-- User directory with email from auth.users (support + platform admins)
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search TEXT DEFAULT NULL,
  p_role   public.user_role DEFAULT NULL,
  p_limit  INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  email TEXT,
  full_name TEXT,
  phone TEXT,
  role public.user_role,
  country_code VARCHAR(3),
  onboarding_completed BOOLEAN,
  is_suspended BOOLEAN,
  suspended_reason TEXT,
  created_at TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ,
  business_count BIGINT,
  total_count BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.is_support_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id, u.email::TEXT, p.full_name, p.phone, p.role, p.country_code,
         p.onboarding_completed, p.is_suspended, p.suspended_reason,
         p.created_at, u.last_sign_in_at,
         (SELECT count(*) FROM public.businesses b WHERE b.owner_id = p.id),
         count(*) OVER ()
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE (p_role IS NULL OR p.role = p_role)
     AND (p_search IS NULL OR p_search = ''
          OR p.full_name ILIKE '%' || p_search || '%'
          OR u.email ILIKE '%' || p_search || '%'
          OR p.phone ILIKE '%' || p_search || '%')
   ORDER BY p.created_at DESC
   LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0);
END;
$$;

-- Platform-wide counters for the overview (aggregates only, no private rows)
CREATE OR REPLACE FUNCTION public.admin_platform_stats()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result JSONB;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'users_total',          (SELECT count(*) FROM public.profiles),
    'users_new_30d',        (SELECT count(*) FROM public.profiles WHERE created_at > now() - interval '30 days'),
    'users_suspended',      (SELECT count(*) FROM public.profiles WHERE is_suspended),
    'staff_total',          (SELECT count(*) FROM public.profiles WHERE role IN ('PLATFORM_ADMIN','RESEARCH_ADMIN','SUPPORT_AGENT')),
    'businesses_total',     (SELECT count(*) FROM public.businesses),
    'businesses_active',    (SELECT count(*) FROM public.businesses WHERE status = 'ACTIVE'),
    'businesses_pending',   (SELECT count(*) FROM public.businesses WHERE status = 'PENDING'),
    'organizations_total',  (SELECT count(*) FROM public.organizations),
    'subscriptions_active', (SELECT count(*) FROM public.subscriptions WHERE status IN ('ACTIVE','TRIAL')),
    'subscriptions_past_due', (SELECT count(*) FROM public.subscriptions WHERE status = 'PAST_DUE'),
    'revenue_30d_rwf',      (SELECT COALESCE(sum(amount), 0) FROM public.payments
                              WHERE status = 'COMPLETED' AND currency = 'RWF'
                                AND created_at > now() - interval '30 days'),
    'revenue_total_rwf',    (SELECT COALESCE(sum(amount), 0) FROM public.payments
                              WHERE status = 'COMPLETED' AND currency = 'RWF'),
    'payments_failed_30d',  (SELECT count(*) FROM public.payments
                              WHERE status = 'FAILED' AND created_at > now() - interval '30 days'),
    'webhooks_unprocessed', (SELECT count(*) FROM public.payment_webhook_events WHERE NOT processed),
    'sources_pending',      (SELECT count(*) FROM public.research_sources WHERE status = 'PENDING_REVIEW'),
    'sources_error',        (SELECT count(*) FROM public.research_sources WHERE status = 'ERROR'),
    'jobs_running',         (SELECT count(*) FROM public.research_jobs WHERE status IN ('PENDING','RUNNING')),
    'jobs_failed_7d',       (SELECT count(*) FROM public.research_jobs
                              WHERE status = 'FAILED' AND created_at > now() - interval '7 days'),
    'documents_pending',    (SELECT count(*) FROM public.research_documents WHERE NOT is_approved AND NOT is_quarantined),
    'knowledge_chunks',     (SELECT count(*) FROM public.knowledge_chunks),
    'ai_conversations_30d', (SELECT count(*) FROM public.ai_conversations WHERE created_at > now() - interval '30 days'),
    'ai_messages_30d',      (SELECT count(*) FROM public.ai_messages WHERE created_at > now() - interval '30 days'),
    'ai_avg_rating_30d',    (SELECT round(avg(rating)::numeric, 2) FROM public.ai_feedback
                              WHERE rating IS NOT NULL AND created_at > now() - interval '30 days'),
    'ai_proposals_pending', (SELECT count(*) FROM public.ai_update_proposals WHERE status = 'PENDING'),
    'active_model',         (SELECT jsonb_build_object('version_name', version_name, 'model_id', model_id)
                               FROM public.ai_model_versions WHERE is_active LIMIT 1)
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(TEXT, public.user_role, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_platform_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_activate_model_version(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_activate_prompt_version(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(TEXT, public.user_role, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_platform_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activate_model_version(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activate_prompt_version(UUID) TO authenticated;

-- ============================================================
-- BOOTSTRAP: make yourself the first platform admin (run once, manually)
-- ============================================================
-- UPDATE public.profiles SET role = 'PLATFORM_ADMIN'
--  WHERE id = (SELECT id FROM auth.users WHERE email = 'you@example.com');
