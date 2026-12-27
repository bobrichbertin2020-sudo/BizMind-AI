-- Subscriptions and payments
-- Run order: 4 (depends on 002)

DO $$ BEGIN
  CREATE TYPE public.subscription_status AS ENUM ('ACTIVE', 'INACTIVE', 'PAST_DUE', 'CANCELLED', 'TRIAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT         NOT NULL,
  slug        TEXT         NOT NULL UNIQUE,
  description TEXT,
  price_rwf   NUMERIC(10,2) NOT NULL DEFAULT 0,
  interval    VARCHAR(20)  NOT NULL DEFAULT 'monthly',
  features    JSONB        NOT NULL DEFAULT '[]',
  limits      JSONB        NOT NULL DEFAULT '{}',
  is_active   BOOLEAN      NOT NULL DEFAULT true,
  sort_order  INTEGER      NOT NULL DEFAULT 999,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  org_id       UUID         REFERENCES public.organizations(id) ON DELETE SET NULL,
  plan_id      UUID         NOT NULL REFERENCES public.subscription_plans(id),
  status       public.subscription_status NOT NULL DEFAULT 'INACTIVE',
  started_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subs_user ON public.subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subs_status ON public.subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_subs_expires ON public.subscriptions(expires_at);

CREATE TABLE IF NOT EXISTS public.payments (
  id                UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  subscription_id   UUID         REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  amount            NUMERIC(10,2) NOT NULL,
  currency          VARCHAR(3)   NOT NULL DEFAULT 'RWF',
  status            public.payment_status NOT NULL DEFAULT 'PENDING',
  provider          TEXT         NOT NULL,
  provider_reference TEXT,
  phone_number      TEXT,
  idempotency_key   TEXT         NOT NULL UNIQUE,
  metadata          JSONB        NOT NULL DEFAULT '{}',
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payments_user ON public.payments(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(status);
CREATE INDEX IF NOT EXISTS idx_payments_provider_ref ON public.payments(provider_reference);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  provider        TEXT         NOT NULL,
  event_type      TEXT         NOT NULL,
  event_id        TEXT         NOT NULL,
  payload         JSONB        NOT NULL,
  processed       BOOLEAN      NOT NULL DEFAULT false,
  processed_at    TIMESTAMPTZ,
  error           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE(provider, event_id)
);

CREATE TABLE IF NOT EXISTS public.invoices (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  subscription_id UUID         REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  payment_id      UUID         REFERENCES public.payments(id) ON DELETE SET NULL,
  invoice_number  TEXT         NOT NULL UNIQUE,
  amount          NUMERIC(10,2) NOT NULL,
  currency        VARCHAR(3)   NOT NULL DEFAULT 'RWF',
  issued_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
  due_at          TIMESTAMPTZ,
  paid_at         TIMESTAMPTZ
);

CREATE TRIGGER subscriptions_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TRIGGER payments_updated_at BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
