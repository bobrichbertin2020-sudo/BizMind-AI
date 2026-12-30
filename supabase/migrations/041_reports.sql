-- Reports: monthly business report. The numbers are worked out by the app; the
-- AI only writes a short summary of them, saved here with the model and prompt
-- versions used. A new versioned prompt (business_monthly_report) is added.
-- On the 1st of each month every business owner with records last month gets a
-- "monthly report ready" notification (email only if they switch it on).
-- Safe to re-run.

-- ---------- 1. Saved AI summaries (every new summary is a new row) ----------
CREATE TABLE IF NOT EXISTS public.business_reports (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id       UUID        NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  month             DATE        NOT NULL CHECK (month = date_trunc('month', month)::date),
  content           JSONB       NOT NULL,
  facts             JSONB       NOT NULL DEFAULT '{}',
  language          TEXT        NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'rw', 'fr')),
  model_version_id  UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  prompt_version_id UUID        REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  created_by        UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (octet_length(content::text) <= 20000 AND octet_length(facts::text) <= 20000)
);
CREATE INDEX IF NOT EXISTS idx_business_reports_month ON public.business_reports(business_id, month, created_at DESC);

ALTER TABLE public.business_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "business_reports_read" ON public.business_reports;
CREATE POLICY "business_reports_read" ON public.business_reports
  FOR SELECT USING (public.can_access_business(business_id));
DROP POLICY IF EXISTS "business_reports_insert" ON public.business_reports;
CREATE POLICY "business_reports_insert" ON public.business_reports
  FOR INSERT WITH CHECK (public.can_access_business(business_id) AND created_by = auth.uid());
DROP POLICY IF EXISTS "business_reports_delete" ON public.business_reports;
CREATE POLICY "business_reports_delete" ON public.business_reports
  FOR DELETE USING (public.can_access_business(business_id));
REVOKE UPDATE ON public.business_reports FROM anon, authenticated;

-- ---------- 2. The AI prompt (version 1; change it in Admin → AI by adding versions) ----------
INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT 'Business monthly report v1', 'business_monthly_report', $p$You are BizMind, a practical business advisor for small businesses in Rwanda.
Below are the CHECKED NUMBERS of one business for one month. They were worked out from the owner's own records.
Write a short monthly report for the owner, in simple words.

Rules:
- Use ONLY the numbers given below. Never invent, estimate or recalculate a number. If something is not in the numbers, do not mention it as a fact.
- If there are very few records, say so kindly and suggest recording all sales and costs.
- Amounts are in Rwandan francs (RWF). Write amounts as they are given.
- Be honest: if the month was a loss, say it clearly and say what can help.
- Write in {{language}}.

Return ONLY a JSON object with these keys:
{"summary": string (3-5 sentences about how the month went),
 "wins": [string] (0-4 good things, each one short sentence),
 "watch": [string] (0-4 things to watch or fix, each one short sentence),
 "next_steps": [string] (2-4 simple actions for next month)}

NUMBERS:
{{facts}}$p$, '["facts", "language"]'::jsonb, true, now()
WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions WHERE prompt_type = 'business_monthly_report');

-- ---------- 3. Notification kind "reports": in the app on, email OFF unless switched on ----------
CREATE OR REPLACE FUNCTION public.notification_category(p_type TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_type IN ('idea_ready', 'idea_updated') THEN 'ai_tasks'
    WHEN p_type = 'low_stock' THEN 'stock'
    WHEN p_type = 'monthly_report' THEN 'reports'
    WHEN p_type = 'chat_expiring' THEN 'chats'
    WHEN p_type = 'broadcast' THEN 'news'
    WHEN p_type LIKE 'staff_%' THEN 'staff'
    ELSE 'account'
  END;
$$;

CREATE OR REPLACE FUNCTION public.wants_notification_email(p_user UUID, p_type TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.notification_category(p_type) IN ('account', 'staff') THEN true
    ELSE COALESCE((SELECT notification_prefs ->> ('email_' || public.notification_category(p_type)) FROM public.profiles WHERE id = p_user),
                  CASE WHEN public.notification_category(p_type) = 'reports' THEN 'false' ELSE 'true' END) <> 'false'
  END;
$$;
REVOKE ALL ON FUNCTION public.wants_notification_email(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- 4. Monthly "your report is ready" (1st of the month, 07:00 Kigali) ----------
CREATE OR REPLACE FUNCTION public.send_monthly_report_notices(p_month DATE DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_month DATE := COALESCE(date_trunc('month', p_month)::date,
                           (date_trunc('month', (now() AT TIME ZONE 'Africa/Kigali')) - INTERVAL '1 month')::date);
  v_end DATE := (v_month + INTERVAL '1 month')::date;
  r RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR r IN
    SELECT b.id, b.name, b.owner_id,
           COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'INCOME'), 0)  AS income,
           COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'EXPENSE'), 0) AS expenses,
           COUNT(t.id) AS n
      FROM public.businesses b
      JOIN public.transactions t ON t.business_id = b.id AND t.transaction_date >= v_month AND t.transaction_date < v_end
     WHERE b.status = 'ACTIVE' AND b.owner_id IS NOT NULL
     GROUP BY b.id, b.name, b.owner_id
  LOOP
    IF public.notify(r.owner_id, 'monthly_report',
         jsonb_build_object('business_id', r.id, 'business', r.name, 'month', to_char(v_month, 'YYYY-MM'),
                            'income', trim_scale(r.income), 'expenses', trim_scale(r.expenses),
                            'profit', trim_scale(r.income - r.expenses), 'records', r.n),
         '/dashboard/reports?business=' || r.id || '&month=' || to_char(v_month, 'YYYY-MM'),
         'monthly_report:' || r.id || ':' || to_char(v_month, 'YYYY-MM')) IS NOT NULL THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.send_monthly_report_notices(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_monthly_report_notices(DATE) TO service_role;

DO $$
BEGIN
  PERFORM cron.unschedule('monthly-report-notices') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'monthly-report-notices');
  PERFORM cron.schedule('monthly-report-notices', '0 5 1 * *', 'SELECT public.send_monthly_report_notices()');
END $$;
