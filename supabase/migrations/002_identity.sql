-- Identity: profiles, organizations, members
-- Run order: 2 (depends on 001_geography)

-- Enums
DO $$ BEGIN
  CREATE TYPE public.user_role AS ENUM (
    'PLATFORM_ADMIN', 'RESEARCH_ADMIN', 'SUPPORT_AGENT',
    'ORGANIZATION_OWNER', 'BUSINESS_MANAGER', 'BUSINESS_STAFF', 'INDIVIDUAL_USER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.org_member_role AS ENUM ('OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Profiles (extends auth.users 1:1)
CREATE TABLE IF NOT EXISTS public.profiles (
  id              UUID         PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name       TEXT,
  avatar_url      TEXT,
  phone           TEXT,
  country_code    VARCHAR(3)   REFERENCES public.countries(code) ON DELETE SET NULL,
  language        VARCHAR(10)  NOT NULL DEFAULT 'en',
  role            public.user_role NOT NULL DEFAULT 'INDIVIDUAL_USER',
  onboarding_completed BOOLEAN NOT NULL DEFAULT false,
  bio             TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS 'Extended user profiles linked to Supabase auth.users';

CREATE INDEX IF NOT EXISTS idx_profiles_country ON public.profiles(country_code);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- Organizations (tenants)
CREATE TABLE IF NOT EXISTS public.organizations (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT         NOT NULL,
  slug        TEXT         NOT NULL UNIQUE,
  description TEXT,
  logo_url    TEXT,
  owner_id    UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  country_code VARCHAR(3)  REFERENCES public.countries(code) ON DELETE SET NULL,
  website     TEXT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_orgs_owner ON public.organizations(owner_id);
CREATE INDEX IF NOT EXISTS idx_orgs_country ON public.organizations(country_code);

-- Organization members
CREATE TABLE IF NOT EXISTS public.organization_members (
  id          UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      UUID         NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id     UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        public.org_member_role NOT NULL DEFAULT 'MEMBER',
  invited_by  UUID         REFERENCES auth.users(id) ON DELETE SET NULL,
  joined_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  UNIQUE(org_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.organization_members(user_id);
CREATE INDEX IF NOT EXISTS idx_org_members_org ON public.organization_members(org_id);

-- Auto-create profile on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'avatar_url'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TRIGGER organizations_updated_at BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
