-- ============================================================
-- 029: Payments on/off switch ("free mode")
--   * platform_settings: small key/value table for platform-wide switches.
--   * billing_enabled(): false (the default) = BizMind is free for everyone:
--       - plan_limit() returns -1 (unlimited) for every key, so the insert
--         triggers and the chat limit let everything through;
--       - available_payment_providers() returns nothing;
--       - complete_payment() refuses to activate a plan.
--     Usage counters keep counting, so usage history isn't lost.
--   * Only a platform admin can change the switch (Admin → Billing).
-- Everything from 023–028 stays in place: turning the switch on restores it.
-- Safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key        TEXT        PRIMARY KEY,
  value      JSONB       NOT NULL,
  updated_by UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "platform_settings_admin_read" ON public.platform_settings;
CREATE POLICY "platform_settings_admin_read" ON public.platform_settings
  FOR SELECT USING (public.is_staff());
DROP POLICY IF EXISTS "platform_settings_admin_write" ON public.platform_settings;
CREATE POLICY "platform_settings_admin_write" ON public.platform_settings
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

REVOKE ALL ON public.platform_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON public.platform_settings TO authenticated;

DROP TRIGGER IF EXISTS platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER platform_settings_updated_at BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Start in free mode (only if the switch was never set)
INSERT INTO public.platform_settings (key, value) VALUES ('billing_enabled', 'false')
ON CONFLICT (key) DO NOTHING;

-- Anyone (also signed-out visitors, for the landing page) may ask whether payments are on
CREATE OR REPLACE FUNCTION public.billing_enabled()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT value = 'true'::jsonb FROM public.platform_settings WHERE key = 'billing_enabled'), false);
$$;
REVOKE ALL ON FUNCTION public.billing_enabled() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.billing_enabled() TO anon, authenticated, service_role;

-- ---- Limits: unlimited for everyone while payments are off ----
CREATE OR REPLACE FUNCTION public.plan_limit(p_user UUID, p_key TEXT)
RETURNS INTEGER LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limits JSONB;
BEGIN
  IF NOT public.billing_enabled() THEN RETURN -1; END IF;
  IF p_user IS NULL OR public.is_staff(p_user) THEN RETURN -1; END IF;
  SELECT limits INTO v_limits FROM public.plan_limits_for(p_user);
  IF v_limits IS NULL OR NOT (v_limits ? p_key) OR jsonb_typeof(v_limits -> p_key) <> 'number' THEN
    RETURN -1;
  END IF;
  RETURN (v_limits ->> p_key)::INTEGER;
END;
$$;

-- ---- No payment methods while payments are off ----
CREATE OR REPLACE FUNCTION public.available_payment_providers()
RETURNS TABLE (provider TEXT, display_name TEXT, environment TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.provider, p.display_name, p.environment
    FROM public.payment_providers p
   WHERE public.billing_enabled()
     AND p.enabled AND (p.provider <> 'TEST' OR public.is_staff())
   ORDER BY CASE p.provider WHEN 'MTN_MOMO' THEN 1 WHEN 'AIRTEL_MONEY' THEN 2 ELSE 3 END;
$$;

-- ---- No plan activations while payments are off ----
-- Wraps the 026 logic: rename the original once, then guard it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'complete_payment_core' AND pronamespace = 'public'::regnamespace) THEN
    ALTER FUNCTION public.complete_payment(UUID, NUMERIC, TEXT, UUID, TEXT) RENAME TO complete_payment_core;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.complete_payment_core(UUID, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.complete_payment(
  p_payment_id      UUID,
  p_reported_amount NUMERIC,
  p_financial_id    TEXT DEFAULT NULL,
  p_manual_by       UUID DEFAULT NULL,
  p_note            TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.billing_enabled() THEN
    RAISE EXCEPTION 'Payments are switched off: no plan can be activated';
  END IF;
  RETURN public.complete_payment_core(p_payment_id, p_reported_amount, p_financial_id, p_manual_by, p_note);
END;
$$;
REVOKE ALL ON FUNCTION public.complete_payment(UUID, NUMERIC, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_payment(UUID, NUMERIC, TEXT, UUID, TEXT) TO service_role;
