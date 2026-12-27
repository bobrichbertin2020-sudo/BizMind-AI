-- Businesses and business membership
-- Run order: 3 (depends on 001, 002)

DO $$ BEGIN
  CREATE TYPE public.business_status AS ENUM ('ACTIVE', 'INACTIVE', 'PENDING', 'SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.businesses (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID         REFERENCES public.organizations(id) ON DELETE SET NULL,
  owner_id        UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name            TEXT         NOT NULL,
  description     TEXT,
  industry_id     UUID         REFERENCES public.industries(id) ON DELETE SET NULL,
  country_code    VARCHAR(3)   REFERENCES public.countries(code) ON DELETE SET NULL,
  city_id         UUID         REFERENCES public.cities(id) ON DELETE SET NULL,
  address         TEXT,
  phone           TEXT,
  email           TEXT,
  website         TEXT,
  logo_url        TEXT,
  status          public.business_status NOT NULL DEFAULT 'ACTIVE',
  founded_date    DATE,
  employee_count  INTEGER,
  annual_revenue  NUMERIC(15,2),
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_businesses_owner ON public.businesses(owner_id);
CREATE INDEX IF NOT EXISTS idx_businesses_org ON public.businesses(org_id);
CREATE INDEX IF NOT EXISTS idx_businesses_country ON public.businesses(country_code);
CREATE INDEX IF NOT EXISTS idx_businesses_industry ON public.businesses(industry_id);
CREATE INDEX IF NOT EXISTS idx_businesses_status ON public.businesses(status);

CREATE TABLE IF NOT EXISTS public.business_members (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id      UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role         public.org_member_role NOT NULL DEFAULT 'MEMBER',
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE(business_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_biz_members_user ON public.business_members(user_id);
CREATE INDEX IF NOT EXISTS idx_biz_members_biz ON public.business_members(business_id);

-- Business goals/targets
CREATE TABLE IF NOT EXISTS public.business_goals (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  title        TEXT         NOT NULL,
  description  TEXT,
  target_value NUMERIC(15,2),
  target_date  DATE,
  achieved     BOOLEAN      NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_goals_business ON public.business_goals(business_id);

CREATE TRIGGER businesses_updated_at BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
