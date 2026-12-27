-- Geography: countries, cities
-- Run order: 1 (no dependencies)

CREATE TABLE IF NOT EXISTS public.countries (
  code        VARCHAR(3)   PRIMARY KEY,
  name        TEXT         NOT NULL,
  currency_code  VARCHAR(3) NOT NULL DEFAULT 'USD',
  currency_symbol TEXT     NOT NULL DEFAULT '$',
  flag_emoji  TEXT,
  is_active   BOOLEAN      NOT NULL DEFAULT true,
  sort_order  INTEGER      NOT NULL DEFAULT 999
);

COMMENT ON TABLE public.countries IS 'Supported countries for BIZMIND AI';

CREATE TABLE IF NOT EXISTS public.country_settings (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code VARCHAR(3)  NOT NULL REFERENCES public.countries(code) ON DELETE CASCADE,
  setting_key TEXT         NOT NULL,
  setting_value TEXT       NOT NULL,
  UNIQUE(country_code, setting_key)
);

CREATE TABLE IF NOT EXISTS public.cities (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code VARCHAR(3)  NOT NULL REFERENCES public.countries(code) ON DELETE CASCADE,
  name        TEXT         NOT NULL,
  district    TEXT,
  is_active   BOOLEAN      NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS idx_cities_country ON public.cities(country_code);

-- Industries (can be country-specific or global)
CREATE TABLE IF NOT EXISTS public.industries (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT         NOT NULL,
  slug        TEXT         NOT NULL,
  description TEXT,
  parent_id   UUID         REFERENCES public.industries(id) ON DELETE SET NULL,
  country_code VARCHAR(3)  REFERENCES public.countries(code) ON DELETE SET NULL,
  icon        TEXT,
  is_active   BOOLEAN      NOT NULL DEFAULT true,
  sort_order  INTEGER      NOT NULL DEFAULT 999,
  UNIQUE(slug, country_code)
);

CREATE INDEX IF NOT EXISTS idx_industries_country ON public.industries(country_code);
CREATE INDEX IF NOT EXISTS idx_industries_parent ON public.industries(parent_id);
