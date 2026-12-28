-- ============================================================
-- 023: Enforce subscription plan limits
--   * plan_limits_for(uid)   → the user's plan (active subscription, else Free)
--   * plan_limit(uid, key)   → one limit; -1 = unlimited (also for staff)
--   * my_plan_usage()        → plan + usage for the signed-in user (for the UI)
--   * triggers on businesses / business_ideas refuse inserts over the limit,
--     so the limit holds no matter which page or client does the insert.
-- Limits live in subscription_plans.limits (JSONB), e.g.
--   {"businesses": 1, "ai_messages_per_day": 10, "business_ideas_per_month": 3}
-- Safe to re-run.
-- ============================================================

-- Start of the current day / month in Rwanda time
CREATE OR REPLACE FUNCTION public.kigali_period_start(p_unit TEXT)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT date_trunc(p_unit, now() AT TIME ZONE 'Africa/Kigali') AT TIME ZONE 'Africa/Kigali';
$$;

-- The plan that applies to a user: newest active, unexpired subscription, else the Free plan
CREATE OR REPLACE FUNCTION public.plan_limits_for(p_user UUID)
RETURNS TABLE (slug TEXT, name TEXT, limits JSONB)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.slug, x.name, x.limits FROM (
    SELECT p.slug::TEXT, p.name::TEXT, p.limits, 0 AS rank, s.started_at
      FROM public.subscriptions s
      JOIN public.subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = p_user
       AND s.status = 'ACTIVE'
       AND (s.expires_at IS NULL OR s.expires_at > now())
    UNION ALL
    SELECT p.slug::TEXT, p.name::TEXT, p.limits, 1 AS rank, NULL
      FROM public.subscription_plans p
     WHERE p.slug = 'free'
  ) x
  ORDER BY x.rank, x.started_at DESC NULLS LAST
  LIMIT 1;
$$;

-- One limit. -1 = unlimited: staff, a missing key, or no plan rows at all.
CREATE OR REPLACE FUNCTION public.plan_limit(p_user UUID, p_key TEXT)
RETURNS INTEGER LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limits JSONB;
BEGIN
  IF p_user IS NULL OR public.is_staff(p_user) THEN RETURN -1; END IF;
  SELECT limits INTO v_limits FROM public.plan_limits_for(p_user);
  IF v_limits IS NULL OR NOT (v_limits ? p_key) OR jsonb_typeof(v_limits -> p_key) <> 'number' THEN
    RETURN -1;
  END IF;
  RETURN (v_limits ->> p_key)::INTEGER;
END;
$$;

-- Plan and usage for the signed-in user (dashboard, subscription page, chat)
CREATE OR REPLACE FUNCTION public.my_plan_usage()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_plan RECORD;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_plan FROM public.plan_limits_for(v_uid);
  RETURN jsonb_build_object(
    'plan_slug', COALESCE(v_plan.slug, 'free'),
    'plan_name', COALESCE(v_plan.name, 'Free'),
    'is_staff',  public.is_staff(v_uid),
    'limits', jsonb_build_object(
      'businesses',               public.plan_limit(v_uid, 'businesses'),
      'business_ideas_per_month', public.plan_limit(v_uid, 'business_ideas_per_month'),
      'ai_messages_per_day',      public.plan_limit(v_uid, 'ai_messages_per_day')
    ),
    'usage', jsonb_build_object(
      'businesses', (SELECT count(*) FROM public.businesses WHERE owner_id = v_uid),
      'business_ideas_per_month', (SELECT count(*) FROM public.business_ideas
                                    WHERE user_id = v_uid AND created_at >= public.kigali_period_start('month')),
      'ai_messages_per_day', (SELECT count(*) FROM public.ai_usage_log
                               WHERE user_id = v_uid AND task = 'chat' AND used_tier IS NOT NULL
                                 AND created_at >= public.kigali_period_start('day'))
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.plan_limits_for(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.plan_limit(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_plan_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan_usage() TO authenticated;
GRANT EXECUTE ON FUNCTION public.plan_limit(UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.plan_limits_for(UUID) TO service_role;

-- ---- Business profiles ----
CREATE OR REPLACE FUNCTION public.enforce_business_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit INTEGER;
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- service role / background jobs
  v_limit := public.plan_limit(NEW.owner_id, 'businesses');
  IF v_limit < 0 THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.businesses WHERE owner_id = NEW.owner_id;
  IF v_count >= v_limit THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = format('Your plan allows %s business profile%s. Upgrade your plan to add more.',
                       v_limit, CASE WHEN v_limit = 1 THEN '' ELSE 's' END),
      HINT = 'plan_limit:businesses';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_business_limit ON public.businesses;
CREATE TRIGGER trg_enforce_business_limit
  BEFORE INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_business_limit();

-- ---- Saved business ideas per month ----
CREATE OR REPLACE FUNCTION public.enforce_idea_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit INTEGER;
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  v_limit := public.plan_limit(NEW.user_id, 'business_ideas_per_month');
  IF v_limit < 0 THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM public.business_ideas
   WHERE user_id = NEW.user_id AND created_at >= public.kigali_period_start('month');
  IF v_count >= v_limit THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = format('Your plan allows %s saved business idea%s a month. Upgrade your plan to save more.',
                       v_limit, CASE WHEN v_limit = 1 THEN '' ELSE 's' END),
      HINT = 'plan_limit:business_ideas_per_month';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_idea_limit ON public.business_ideas;
CREATE TRIGGER trg_enforce_idea_limit
  BEFORE INSERT ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.enforce_idea_limit();
