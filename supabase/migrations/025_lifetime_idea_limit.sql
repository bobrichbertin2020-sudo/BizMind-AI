-- ============================================================
-- 025: Free plan = 3 business ideas for the life of the account
--   * plan_usage_counters: running totals that never go down (deleting an
--     idea does not give the slot back). Users can read their own; only
--     SECURITY DEFINER triggers write to it.
--   * new limit key "business_ideas_total" (lifetime); -1 = unlimited.
--     "business_ideas_per_month" is still honoured if a plan sets it.
--   * Free: business_ideas_total = 3; paid plans: unlimited.
-- Safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.plan_usage_counters (
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  key        TEXT        NOT NULL,
  count      INTEGER     NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

ALTER TABLE public.plan_usage_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plan_usage_counters_read" ON public.plan_usage_counters;
CREATE POLICY "plan_usage_counters_read" ON public.plan_usage_counters
  FOR SELECT USING (user_id = auth.uid() OR public.is_staff());
-- No insert / update / delete policies: users can't change their own counts.

-- Backfill: ideas each user has saved so far (only ever raises the count)
INSERT INTO public.plan_usage_counters (user_id, key, count)
SELECT user_id, 'business_ideas_total', count(*)::INTEGER
  FROM public.business_ideas GROUP BY user_id
ON CONFLICT (user_id, key) DO UPDATE
  SET count = GREATEST(public.plan_usage_counters.count, EXCLUDED.count), updated_at = now();

CREATE OR REPLACE FUNCTION public.usage_counter(p_user UUID, p_key TEXT)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT count FROM public.plan_usage_counters WHERE user_id = p_user AND key = p_key), 0);
$$;
REVOKE ALL ON FUNCTION public.usage_counter(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usage_counter(UUID, TEXT) TO authenticated, service_role;

-- ---- Idea limit: lifetime total and (optionally) per month ----
CREATE OR REPLACE FUNCTION public.enforce_idea_limit()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit INTEGER;
  v_count INTEGER;
  v_plan  TEXT;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF; -- service role / background jobs
  SELECT name INTO v_plan FROM public.plan_limits_for(NEW.user_id);

  v_limit := public.plan_limit(NEW.user_id, 'business_ideas_total');
  IF v_limit >= 0 AND public.usage_counter(NEW.user_id, 'business_ideas_total') >= v_limit THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = format('Your %s plan includes %s business idea%s in total, and you''ve used %s. Upgrade to a paid plan for unlimited ideas.',
                       COALESCE(v_plan, 'current'), v_limit, CASE WHEN v_limit = 1 THEN '' ELSE 's' END,
                       CASE WHEN v_limit = 1 THEN 'it' ELSE 'them all' END),
      HINT = 'plan_limit:business_ideas_total';
  END IF;

  v_limit := public.plan_limit(NEW.user_id, 'business_ideas_per_month');
  IF v_limit >= 0 THEN
    SELECT count(*) INTO v_count FROM public.business_ideas
     WHERE user_id = NEW.user_id AND created_at >= public.kigali_period_start('month');
    IF v_count >= v_limit THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = format('Your plan allows %s saved business idea%s a month. Upgrade your plan to save more.',
                         v_limit, CASE WHEN v_limit = 1 THEN '' ELSE 's' END),
        HINT = 'plan_limit:business_ideas_per_month';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Count every saved idea, after the insert succeeds
CREATE OR REPLACE FUNCTION public.count_saved_idea()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.plan_usage_counters (user_id, key, count)
  VALUES (NEW.user_id, 'business_ideas_total', 1)
  ON CONFLICT (user_id, key) DO UPDATE
    SET count = public.plan_usage_counters.count + 1, updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_count_saved_idea ON public.business_ideas;
CREATE TRIGGER trg_count_saved_idea
  AFTER INSERT ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.count_saved_idea();

-- ---- Plan settings: Free gets 3 for life, paid plans unlimited ----
UPDATE public.subscription_plans
   SET limits = (limits - 'business_ideas_per_month') || '{"business_ideas_total": 3}'::JSONB
 WHERE slug = 'free';

UPDATE public.subscription_plans
   SET limits = (limits - 'business_ideas_per_month') || '{"business_ideas_total": -1}'::JSONB
 WHERE slug IN ('starter', 'professional', 'business');

UPDATE public.subscription_plans
   SET features = (
     SELECT COALESCE(jsonb_agg(CASE WHEN e = 'Business discovery (3/month)' THEN '3 business ideas (lifetime)' ELSE e END), '[]'::JSONB)
       FROM jsonb_array_elements_text(features) AS e
   )
 WHERE slug = 'free' AND features ? 'Business discovery (3/month)';

-- ---- Plan + usage for the UI, now with the lifetime idea total ----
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
      'business_ideas_total',     public.plan_limit(v_uid, 'business_ideas_total'),
      'business_ideas_per_month', public.plan_limit(v_uid, 'business_ideas_per_month'),
      'ai_messages_per_day',      public.plan_limit(v_uid, 'ai_messages_per_day')
    ),
    'usage', jsonb_build_object(
      'businesses', (SELECT count(*) FROM public.businesses WHERE owner_id = v_uid),
      'business_ideas_total', public.usage_counter(v_uid, 'business_ideas_total'),
      'business_ideas_per_month', (SELECT count(*) FROM public.business_ideas
                                    WHERE user_id = v_uid AND created_at >= public.kigali_period_start('month')),
      'ai_messages_per_day', (SELECT count(*) FROM public.ai_usage_log
                               WHERE user_id = v_uid AND task = 'chat' AND used_tier IS NOT NULL
                                 AND created_at >= public.kigali_period_start('day'))
    )
  );
END;
$$;
