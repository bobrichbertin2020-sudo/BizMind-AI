-- ============================================================
-- 026: Mobile money subscriptions (MTN MoMo, Airtel Money)
--   * SECURITY FIX: users could insert/update their own subscriptions
--     ("subscriptions_own" was FOR ALL). Now they can only read them;
--     plans are activated only by complete_payment() (service role) or an admin.
--   * payment_providers: per-network settings, keys stored encrypted by the
--     app (AES-256-GCM, PAYMENT_SECRETS_KEY). The encrypted column is never
--     readable through the API; only the service role reads it.
--   * payments: plan, expiry, failure reason, completion time, environment.
--   * complete_payment(): the only way a payment turns into an active plan
--     (idempotent, row-locked, amount must match, writes the invoice).
--   * 3-day grace period after a paid plan ends.
-- Safe to re-run.
-- ============================================================

-- ---------- 1. Subscriptions: users read only ----------
DROP POLICY IF EXISTS "subscriptions_own" ON public.subscriptions;
DROP POLICY IF EXISTS "subscriptions_own_read" ON public.subscriptions;
CREATE POLICY "subscriptions_own_read" ON public.subscriptions
  FOR SELECT USING (user_id = auth.uid());
DROP POLICY IF EXISTS "subscriptions_admin_all" ON public.subscriptions;
CREATE POLICY "subscriptions_admin_all" ON public.subscriptions
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- ---------- 2. Payment providers ----------
CREATE TABLE IF NOT EXISTS public.payment_providers (
  provider           TEXT        PRIMARY KEY CHECK (provider IN ('MTN_MOMO', 'AIRTEL_MONEY', 'TEST')),
  display_name       TEXT        NOT NULL,
  enabled            BOOLEAN     NOT NULL DEFAULT false,
  environment        TEXT        NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'live')),
  receiving_number   TEXT,       -- merchant number, shown for reference (money goes to the account that owns the keys)
  receiving_name     TEXT,
  config             JSONB       NOT NULL DEFAULT '{}',  -- non-secret: base_url, target_env, currency, country
  secrets_encrypted  TEXT,       -- AES-256-GCM blob written by the app; never exposed to clients
  secrets_hint       JSONB       NOT NULL DEFAULT '{}',  -- e.g. {"api_key": "••••a1b2"} so admins can see what's saved
  secrets_updated_at TIMESTAMPTZ,
  updated_by         UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.payment_providers (provider, display_name, enabled, environment, config) VALUES
  ('MTN_MOMO', 'MTN Mobile Money', false, 'sandbox',
   '{"base_url": "https://sandbox.momodeveloper.mtn.com", "target_env": "sandbox", "currency": "EUR"}'),
  ('AIRTEL_MONEY', 'Airtel Money', false, 'sandbox',
   '{"base_url": "https://openapiuat.airtel.africa", "country": "RW", "currency": "RWF"}'),
  ('TEST', 'Test payments (staff only)', true, 'sandbox', '{}')
ON CONFLICT (provider) DO NOTHING;

ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payment_providers_admin_read" ON public.payment_providers;
CREATE POLICY "payment_providers_admin_read" ON public.payment_providers
  FOR SELECT USING (public.is_platform_admin());
DROP POLICY IF EXISTS "payment_providers_admin_update" ON public.payment_providers;
CREATE POLICY "payment_providers_admin_update" ON public.payment_providers
  FOR UPDATE USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- The encrypted keys are never readable or writable through the API: only the service role
REVOKE ALL ON public.payment_providers FROM anon, authenticated;
GRANT SELECT (provider, display_name, enabled, environment, receiving_number, receiving_name,
              config, secrets_hint, secrets_updated_at, updated_by, updated_at)
  ON public.payment_providers TO authenticated;
GRANT UPDATE (enabled, environment, receiving_number, receiving_name, config, updated_by, updated_at)
  ON public.payment_providers TO authenticated;

DROP TRIGGER IF EXISTS payment_providers_updated_at ON public.payment_providers;
CREATE TRIGGER payment_providers_updated_at BEFORE UPDATE ON public.payment_providers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Networks a user can pay with (no settings or keys). TEST only for staff.
CREATE OR REPLACE FUNCTION public.available_payment_providers()
RETURNS TABLE (provider TEXT, display_name TEXT, environment TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.provider, p.display_name, p.environment
    FROM public.payment_providers p
   WHERE p.enabled AND (p.provider <> 'TEST' OR public.is_staff())
   ORDER BY CASE p.provider WHEN 'MTN_MOMO' THEN 1 WHEN 'AIRTEL_MONEY' THEN 2 ELSE 3 END;
$$;
REVOKE ALL ON FUNCTION public.available_payment_providers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.available_payment_providers() TO authenticated;

-- ---------- 3. Payments: more detail ----------
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS plan_id        UUID REFERENCES public.subscription_plans(id) ON DELETE SET NULL;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS environment    TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS expires_at     TIMESTAMPTZ;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS failure_reason TEXT;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS completed_at   TIMESTAMPTZ;
ALTER TABLE public.payments ADD COLUMN IF NOT EXISTS checked_at     TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_payments_pending ON public.payments(created_at) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_invoices_user ON public.invoices(user_id);

CREATE SEQUENCE IF NOT EXISTS public.invoice_number_seq START 1001;

-- ---------- 4. Activate a plan from a confirmed payment ----------
-- Called by the server (service role) only after the network confirmed the payment.
CREATE OR REPLACE FUNCTION public.complete_payment(
  p_payment_id   UUID,
  p_reported_amount NUMERIC,
  p_financial_id TEXT DEFAULT NULL,
  p_manual_by    UUID DEFAULT NULL,
  p_note         TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_pay      public.payments%ROWTYPE;
  v_plan     public.subscription_plans%ROWTYPE;
  v_sub      public.subscriptions%ROWTYPE;
  v_days     INTEGER;
  v_start    TIMESTAMPTZ;
  v_end      TIMESTAMPTZ;
  v_sub_id   UUID;
  v_invoice  TEXT;
BEGIN
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;

  -- Already done: return the same result (callbacks and status checks can race)
  IF v_pay.status = 'COMPLETED' THEN
    RETURN jsonb_build_object('ok', true, 'already', true, 'subscription_id', v_pay.subscription_id);
  END IF;
  IF v_pay.status NOT IN ('PENDING', 'FAILED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Payment is %, it can''t be completed', v_pay.status;
  END IF;
  IF p_manual_by IS NULL AND (p_reported_amount IS NULL OR p_reported_amount < v_pay.amount) THEN
    RAISE EXCEPTION 'Amount mismatch: expected %, network reported %', v_pay.amount, p_reported_amount;
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_pay.plan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment has no plan'; END IF;
  v_days := CASE WHEN v_plan.interval IN ('yearly', 'annual', 'year') THEN 365 ELSE 30 END;

  -- Same plan still running (or in its grace period): add the days to the end date
  SELECT * INTO v_sub FROM public.subscriptions
   WHERE user_id = v_pay.user_id AND status IN ('ACTIVE', 'PAST_DUE') AND plan_id = v_pay.plan_id
     AND (expires_at IS NULL OR expires_at + interval '3 days' > now())
   ORDER BY expires_at DESC NULLS FIRST LIMIT 1;

  IF FOUND THEN
    v_start := GREATEST(COALESCE(v_sub.expires_at, now()), now());
    v_end := v_start + make_interval(days => v_days);
    UPDATE public.subscriptions SET status = 'ACTIVE', expires_at = v_end, cancelled_at = NULL
     WHERE id = v_sub.id;
    v_sub_id := v_sub.id;
  ELSE
    -- New or different plan: end any other running plan, start this one today
    UPDATE public.subscriptions SET status = 'CANCELLED', cancelled_at = now()
     WHERE user_id = v_pay.user_id AND status IN ('ACTIVE', 'PAST_DUE', 'TRIAL');
    v_start := now();
    v_end := v_start + make_interval(days => v_days);
    INSERT INTO public.subscriptions (user_id, plan_id, status, started_at, expires_at)
    VALUES (v_pay.user_id, v_pay.plan_id, 'ACTIVE', v_start, v_end)
    RETURNING id INTO v_sub_id;
  END IF;

  UPDATE public.payments SET
    status = 'COMPLETED',
    subscription_id = v_sub_id,
    completed_at = now(),
    failure_reason = NULL,
    metadata = metadata || jsonb_strip_nulls(jsonb_build_object(
      'financial_transaction_id', p_financial_id,
      'reported_amount', p_reported_amount,
      'manual_by', p_manual_by,
      'manual_note', p_note,
      'period_start', v_start,
      'period_end', v_end))
  WHERE id = v_pay.id;

  v_invoice := 'BM-' || to_char(now() AT TIME ZONE 'Africa/Kigali', 'YYYYMM') || '-' || nextval('public.invoice_number_seq');
  INSERT INTO public.invoices (user_id, subscription_id, payment_id, invoice_number, amount, currency, issued_at, paid_at)
  VALUES (v_pay.user_id, v_sub_id, v_pay.id, v_invoice, v_pay.amount, v_pay.currency, now(), now());

  RETURN jsonb_build_object('ok', true, 'subscription_id', v_sub_id, 'invoice_number', v_invoice,
                            'period_start', v_start, 'period_end', v_end, 'plan_name', v_plan.name);
END;
$$;
REVOKE ALL ON FUNCTION public.complete_payment(UUID, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_payment(UUID, NUMERIC, TEXT, UUID, TEXT) TO service_role;

-- ---------- 5. Grace period: a paid plan keeps working 3 days after it ends ----------
CREATE OR REPLACE FUNCTION public.plan_limits_for(p_user UUID)
RETURNS TABLE (slug TEXT, name TEXT, limits JSONB)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.slug, x.name, x.limits FROM (
    SELECT p.slug::TEXT, p.name::TEXT, p.limits, 0 AS rank, s.started_at
      FROM public.subscriptions s
      JOIN public.subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = p_user
       AND s.status IN ('ACTIVE', 'PAST_DUE')
       AND (s.expires_at IS NULL OR s.expires_at + interval '3 days' > now())
    UNION ALL
    SELECT p.slug::TEXT, p.name::TEXT, p.limits, 1 AS rank, NULL
      FROM public.subscription_plans p
     WHERE p.slug = 'free'
  ) x
  ORDER BY x.rank, x.started_at DESC NULLS LAST
  LIMIT 1;
$$;

-- Plan + usage for the UI, now with the paid plan's end date
CREATE OR REPLACE FUNCTION public.my_plan_usage()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid  UUID := auth.uid();
  v_plan RECORD;
  v_sub  RECORD;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_plan FROM public.plan_limits_for(v_uid);
  SELECT s.expires_at, s.plan_id INTO v_sub FROM public.subscriptions s
   WHERE s.user_id = v_uid AND s.status IN ('ACTIVE', 'PAST_DUE')
     AND (s.expires_at IS NULL OR s.expires_at + interval '3 days' > now())
   ORDER BY s.started_at DESC LIMIT 1;
  RETURN jsonb_build_object(
    'plan_slug', COALESCE(v_plan.slug, 'free'),
    'plan_name', COALESCE(v_plan.name, 'Free'),
    'plan_id', v_sub.plan_id,
    'expires_at', v_sub.expires_at,
    'in_grace', COALESCE(v_sub.expires_at < now(), false),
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
