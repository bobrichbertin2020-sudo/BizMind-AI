-- Audit logs and admin tables
-- Run order: 9

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         REFERENCES auth.users(id) ON DELETE SET NULL,
  action          TEXT         NOT NULL,
  resource_type   TEXT         NOT NULL,
  resource_id     TEXT,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  ip_address      INET,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_user ON public.audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON public.audit_logs(resource_type, resource_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON public.audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS public.admin_actions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id        UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  action_type     TEXT         NOT NULL,
  target_id       TEXT,
  target_type     TEXT,
  details         JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_actions_admin ON public.admin_actions(admin_id);

CREATE TABLE IF NOT EXISTS public.consent_records (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_type    TEXT         NOT NULL,
  granted         BOOLEAN      NOT NULL DEFAULT false,
  granted_at      TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_consent_user ON public.consent_records(user_id);

-- RLS
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_own_read" ON public.audit_logs
  FOR SELECT USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "audit_insert" ON public.audit_logs
  FOR INSERT WITH CHECK (true);

CREATE POLICY "admin_actions_admin_only" ON public.admin_actions
  FOR ALL USING (public.is_platform_admin());

CREATE POLICY "consent_own" ON public.consent_records
  FOR ALL USING (user_id = auth.uid());
