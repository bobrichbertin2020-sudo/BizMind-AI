-- BIZMIND AI - Combined Migrations
-- Run this entire script in Supabase SQL Editor

-- ============================================
-- 001_geography.sql
-- ============================================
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


-- ============================================
-- 002_identity.sql
-- ============================================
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


-- ============================================
-- 003_businesses.sql
-- ============================================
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


-- ============================================
-- 004_subscriptions.sql
-- ============================================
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


-- ============================================
-- 005_research.sql
-- ============================================
-- Research and knowledge infrastructure
-- Run order: 5 (depends on 001)

-- Enable pgvector if not already enabled
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$ BEGIN
  CREATE TYPE public.source_status AS ENUM ('ACTIVE', 'INACTIVE', 'ERROR', 'PENDING_REVIEW');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.research_job_status AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.research_sources (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT         NOT NULL,
  slug            TEXT         NOT NULL UNIQUE,
  description     TEXT,
  url             TEXT         NOT NULL,
  country_code    VARCHAR(3)   REFERENCES public.countries(code) ON DELETE SET NULL,
  source_type     TEXT         NOT NULL DEFAULT 'web',
  reliability_score NUMERIC(3,2) NOT NULL DEFAULT 0.5 CHECK (reliability_score BETWEEN 0 AND 1),
  status          public.source_status NOT NULL DEFAULT 'PENDING_REVIEW',
  crawl_config    JSONB        NOT NULL DEFAULT '{}',
  last_crawled_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.research_jobs (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id       UUID         REFERENCES public.research_sources(id) ON DELETE SET NULL,
  status          public.research_job_status NOT NULL DEFAULT 'PENDING',
  job_type        TEXT         NOT NULL DEFAULT 'crawl',
  config          JSONB        NOT NULL DEFAULT '{}',
  result_summary  JSONB,
  error_message   TEXT,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.research_jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_source ON public.research_jobs(source_id);

CREATE TABLE IF NOT EXISTS public.research_documents (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id       UUID         REFERENCES public.research_sources(id) ON DELETE SET NULL,
  job_id          UUID         REFERENCES public.research_jobs(id) ON DELETE SET NULL,
  title           TEXT,
  url             TEXT,
  content_hash    TEXT         NOT NULL UNIQUE,
  country_code    VARCHAR(3)   REFERENCES public.countries(code) ON DELETE SET NULL,
  industry_id     UUID         REFERENCES public.industries(id) ON DELETE SET NULL,
  published_at    TIMESTAMPTZ,
  language        VARCHAR(10)  NOT NULL DEFAULT 'en',
  is_approved     BOOLEAN      NOT NULL DEFAULT false,
  is_quarantined  BOOLEAN      NOT NULL DEFAULT false,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_docs_source ON public.research_documents(source_id);
CREATE INDEX IF NOT EXISTS idx_docs_country ON public.research_documents(country_code);
CREATE INDEX IF NOT EXISTS idx_docs_approved ON public.research_documents(is_approved);

CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id     UUID         NOT NULL REFERENCES public.research_documents(id) ON DELETE CASCADE,
  chunk_index     INTEGER      NOT NULL,
  content         TEXT         NOT NULL,
  embedding       VECTOR(1536),
  country_code    VARCHAR(3)   REFERENCES public.countries(code) ON DELETE SET NULL,
  industry_id     UUID         REFERENCES public.industries(id) ON DELETE SET NULL,
  chunk_type      TEXT         NOT NULL DEFAULT 'text',
  metadata        JSONB        NOT NULL DEFAULT '{}',
  tsvector_content TSVECTOR,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chunks_document ON public.knowledge_chunks(document_id);
CREATE INDEX IF NOT EXISTS idx_chunks_country ON public.knowledge_chunks(country_code);

-- Vector similarity search index
CREATE INDEX IF NOT EXISTS idx_chunks_embedding ON public.knowledge_chunks
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- Full-text search index
CREATE INDEX IF NOT EXISTS idx_chunks_fts ON public.knowledge_chunks
  USING gin(tsvector_content);

-- Auto-update tsvector
CREATE OR REPLACE FUNCTION public.update_chunk_tsvector()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.tsvector_content := to_tsvector('english', COALESCE(NEW.content, ''));
  RETURN NEW;
END;
$$;

CREATE TRIGGER chunks_tsvector_update BEFORE INSERT OR UPDATE ON public.knowledge_chunks
  FOR EACH ROW EXECUTE FUNCTION public.update_chunk_tsvector();

CREATE TABLE IF NOT EXISTS public.market_insights (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code    VARCHAR(3)   NOT NULL REFERENCES public.countries(code) ON DELETE CASCADE,
  industry_id     UUID         REFERENCES public.industries(id) ON DELETE SET NULL,
  insight_type    TEXT         NOT NULL,
  title           TEXT         NOT NULL,
  content         TEXT         NOT NULL,
  data_points     JSONB        NOT NULL DEFAULT '{}',
  source_ids      UUID[]       NOT NULL DEFAULT '{}',
  confidence      NUMERIC(3,2) NOT NULL DEFAULT 0.5,
  valid_until     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_insights_country ON public.market_insights(country_code);
CREATE INDEX IF NOT EXISTS idx_insights_industry ON public.market_insights(industry_id);
CREATE INDEX IF NOT EXISTS idx_insights_type ON public.market_insights(insight_type);


-- ============================================
-- 006_ai_versions.sql
-- ============================================
-- AI versioning, evaluation, and update management
-- Run order: 6 (depends on 002)

CREATE TABLE IF NOT EXISTS public.ai_model_versions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  version_name    TEXT         NOT NULL,
  provider        TEXT         NOT NULL DEFAULT 'openai',
  model_id        TEXT         NOT NULL,
  embedding_model TEXT         NOT NULL DEFAULT 'text-embedding-3-small',
  configuration   JSONB        NOT NULL DEFAULT '{}',
  is_active       BOOLEAN      NOT NULL DEFAULT false,
  activated_at    TIMESTAMPTZ,
  deactivated_at  TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_prompt_versions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT         NOT NULL,
  prompt_type     TEXT         NOT NULL,
  content         TEXT         NOT NULL,
  variables       JSONB        NOT NULL DEFAULT '[]',
  is_active       BOOLEAN      NOT NULL DEFAULT false,
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  activated_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prompts_active ON public.ai_prompt_versions(is_active, prompt_type);

CREATE TABLE IF NOT EXISTS public.ai_evaluation_runs (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  prompt_version_id UUID       REFERENCES public.ai_prompt_versions(id) ON DELETE SET NULL,
  eval_type       TEXT         NOT NULL,
  config          JSONB        NOT NULL DEFAULT '{}',
  results         JSONB        NOT NULL DEFAULT '{}',
  score           NUMERIC(5,4),
  passed          BOOLEAN,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_update_proposals (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_type   TEXT         NOT NULL,
  current_version JSONB        NOT NULL DEFAULT '{}',
  proposed_version JSONB       NOT NULL DEFAULT '{}',
  improvements    TEXT[],
  risks           TEXT[],
  eval_run_id     UUID         REFERENCES public.ai_evaluation_runs(id) ON DELETE SET NULL,
  status          TEXT         NOT NULL DEFAULT 'PENDING',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_update_approvals (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_id     UUID         NOT NULL REFERENCES public.ai_update_proposals(id) ON DELETE CASCADE,
  reviewed_by     UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  decision        TEXT         NOT NULL,
  reason          TEXT,
  reviewed_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_release_history (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  release_name    TEXT         NOT NULL,
  model_version_id UUID        REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  previous_version_id UUID     REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  approval_id     UUID         REFERENCES public.ai_update_approvals(id) ON DELETE SET NULL,
  rollback_available BOOLEAN   NOT NULL DEFAULT true,
  rolled_back_at  TIMESTAMPTZ,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- AI conversations
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id     UUID         REFERENCES public.businesses(id) ON DELETE SET NULL,
  title           TEXT,
  context         JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_conversations_user ON public.ai_conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_business ON public.ai_conversations(business_id);

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID         NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role            TEXT         NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content         TEXT         NOT NULL,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation ON public.ai_messages(conversation_id);

CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_id      UUID         REFERENCES public.ai_messages(id) ON DELETE SET NULL,
  rating          SMALLINT     CHECK (rating BETWEEN 1 AND 5),
  feedback_type   TEXT,
  comment         TEXT,
  is_anonymous    BOOLEAN      NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ai_recommendations (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID         NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id     UUID         REFERENCES public.businesses(id) ON DELETE SET NULL,
  rec_type        TEXT         NOT NULL,
  title           TEXT         NOT NULL,
  content         TEXT         NOT NULL,
  evidence        JSONB        NOT NULL DEFAULT '[]',
  confidence      NUMERIC(3,2) NOT NULL DEFAULT 0.5,
  acted_upon      BOOLEAN,
  outcome_notes   TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recs_user ON public.ai_recommendations(user_id);
CREATE INDEX IF NOT EXISTS idx_recs_business ON public.ai_recommendations(business_id);

CREATE TRIGGER ai_conversations_updated_at BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

CREATE TRIGGER ai_proposals_updated_at BEFORE UPDATE ON public.ai_update_proposals
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


-- ============================================
-- 007_operations.sql
-- ============================================
-- Business operations: transactions, inventory, customers, suppliers, employees
-- Run order: 7 (depends on 003)

DO $$ BEGIN
  CREATE TYPE public.transaction_type AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.expense_categories (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name         TEXT         NOT NULL,
  description  TEXT,
  color        TEXT,
  parent_id    UUID         REFERENCES public.expense_categories(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name         TEXT         NOT NULL,
  email        TEXT,
  phone        TEXT,
  address      TEXT,
  notes        TEXT,
  total_purchases NUMERIC(15,2) NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_business ON public.customers(business_id);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id           UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name         TEXT         NOT NULL,
  email        TEXT,
  phone        TEXT,
  address      TEXT,
  notes        TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_business ON public.suppliers(business_id);

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name            TEXT         NOT NULL,
  sku             TEXT,
  description     TEXT,
  unit            TEXT         NOT NULL DEFAULT 'unit',
  unit_cost       NUMERIC(10,2) NOT NULL DEFAULT 0,
  selling_price   NUMERIC(10,2) NOT NULL DEFAULT 0,
  quantity_in_stock NUMERIC(10,3) NOT NULL DEFAULT 0,
  reorder_point   NUMERIC(10,3) NOT NULL DEFAULT 0,
  supplier_id     UUID         REFERENCES public.suppliers(id) ON DELETE SET NULL,
  is_active       BOOLEAN      NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_business ON public.inventory_items(business_id);

CREATE TABLE IF NOT EXISTS public.transactions (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  type            public.transaction_type NOT NULL,
  category_id     UUID         REFERENCES public.expense_categories(id) ON DELETE SET NULL,
  customer_id     UUID         REFERENCES public.customers(id) ON DELETE SET NULL,
  supplier_id     UUID         REFERENCES public.suppliers(id) ON DELETE SET NULL,
  amount          NUMERIC(15,2) NOT NULL,
  currency        VARCHAR(3)   NOT NULL DEFAULT 'RWF',
  description     TEXT,
  reference       TEXT,
  transaction_date DATE        NOT NULL DEFAULT CURRENT_DATE,
  receipt_url     TEXT,
  metadata        JSONB        NOT NULL DEFAULT '{}',
  created_by      UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transactions_business ON public.transactions(business_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON public.transactions(transaction_date);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON public.transactions(type);

CREATE TABLE IF NOT EXISTS public.employees (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  full_name       TEXT         NOT NULL,
  email           TEXT,
  phone           TEXT,
  position        TEXT,
  department      TEXT,
  salary          NUMERIC(10,2),
  salary_currency VARCHAR(3)   NOT NULL DEFAULT 'RWF',
  hire_date       DATE,
  end_date        DATE,
  is_active       BOOLEAN      NOT NULL DEFAULT true,
  notes           TEXT,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employees_business ON public.employees(business_id);

CREATE TABLE IF NOT EXISTS public.business_plans (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by      UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title           TEXT         NOT NULL,
  status          TEXT         NOT NULL DEFAULT 'DRAFT',
  content         JSONB        NOT NULL DEFAULT '{}',
  version         INTEGER      NOT NULL DEFAULT 1,
  published_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_plans_business ON public.business_plans(business_id);

CREATE TABLE IF NOT EXISTS public.financial_forecasts (
  id              UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id     UUID         NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  created_by      UUID         NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  title           TEXT         NOT NULL,
  period_months   INTEGER      NOT NULL DEFAULT 12,
  assumptions     JSONB        NOT NULL DEFAULT '{}',
  scenarios       JSONB        NOT NULL DEFAULT '{"pessimistic":{},"realistic":{},"optimistic":{}}',
  results         JSONB        NOT NULL DEFAULT '{}',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_forecasts_business ON public.financial_forecasts(business_id);

CREATE TRIGGER customers_updated_at BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER suppliers_updated_at BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER inventory_updated_at BEFORE UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER transactions_updated_at BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER employees_updated_at BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER plans_updated_at BEFORE UPDATE ON public.business_plans
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER forecasts_updated_at BEFORE UPDATE ON public.financial_forecasts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();


-- ============================================
-- 008_rls.sql
-- ============================================
-- Row Level Security policies
-- Run order: 8 (depends on all previous migrations)

-- ============================================================
-- Enable RLS on all tables
-- ============================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_recommendations ENABLE ROW LEVEL SECURITY;

-- Public read (no auth needed)
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.industries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Helper function: check if user is platform admin
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_platform_admin(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = uid AND role = 'PLATFORM_ADMIN'
  );
$$;

-- Check org membership
CREATE OR REPLACE FUNCTION public.is_org_member(org UUID, uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE org_id = org AND user_id = uid
  );
$$;

-- Check business access
CREATE OR REPLACE FUNCTION public.can_access_business(biz UUID, uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE b.id = biz AND (
      b.owner_id = uid OR
      EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = biz AND bm.user_id = uid) OR
      EXISTS (SELECT 1 FROM public.organizations o
              JOIN public.organization_members om ON om.org_id = o.id
              WHERE o.id = b.org_id AND om.user_id = uid)
    )
  );
$$;

-- ============================================================
-- PUBLIC TABLES (read by all, write by admin)
-- ============================================================
CREATE POLICY "countries_public_read" ON public.countries FOR SELECT USING (true);
CREATE POLICY "cities_public_read" ON public.cities FOR SELECT USING (true);
CREATE POLICY "industries_public_read" ON public.industries FOR SELECT USING (true);
CREATE POLICY "plans_public_read" ON public.subscription_plans FOR SELECT USING (is_active = true);

-- ============================================================
-- PROFILES
-- ============================================================
CREATE POLICY "profiles_own_read" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "profiles_own_update" ON public.profiles
  FOR UPDATE USING (id = auth.uid());

CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

-- ============================================================
-- ORGANIZATIONS
-- ============================================================
CREATE POLICY "orgs_member_read" ON public.organizations
  FOR SELECT USING (
    public.is_org_member(id) OR owner_id = auth.uid() OR public.is_platform_admin()
  );

CREATE POLICY "orgs_owner_write" ON public.organizations
  FOR ALL USING (owner_id = auth.uid() OR public.is_platform_admin());

-- ============================================================
-- ORGANIZATION MEMBERS
-- ============================================================
CREATE POLICY "org_members_read" ON public.organization_members
  FOR SELECT USING (
    public.is_org_member(org_id) OR public.is_platform_admin()
  );

CREATE POLICY "org_members_owner_write" ON public.organization_members
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.organizations WHERE id = org_id AND owner_id = auth.uid())
    OR public.is_platform_admin()
  );

-- ============================================================
-- BUSINESSES
-- ============================================================
CREATE POLICY "businesses_access_read" ON public.businesses
  FOR SELECT USING (
    public.can_access_business(id) OR public.is_platform_admin()
  );

CREATE POLICY "businesses_owner_write" ON public.businesses
  FOR INSERT WITH CHECK (owner_id = auth.uid());

CREATE POLICY "businesses_owner_update" ON public.businesses
  FOR UPDATE USING (
    owner_id = auth.uid() OR public.is_platform_admin()
  );

-- ============================================================
-- BUSINESS MEMBERS
-- ============================================================
CREATE POLICY "biz_members_read" ON public.business_members
  FOR SELECT USING (public.can_access_business(business_id));

CREATE POLICY "biz_members_write" ON public.business_members
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.businesses WHERE id = business_id AND owner_id = auth.uid())
  );

-- ============================================================
-- OPERATIONAL DATA (customers, suppliers, inventory, transactions, employees)
-- ============================================================
CREATE POLICY "customers_access" ON public.customers
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "suppliers_access" ON public.suppliers
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "inventory_access" ON public.inventory_items
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "transactions_access" ON public.transactions
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "employees_access" ON public.employees
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "categories_access" ON public.expense_categories
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "goals_access" ON public.business_goals
  FOR ALL USING (public.can_access_business(business_id));

-- ============================================================
-- PLANS AND FORECASTS
-- ============================================================
CREATE POLICY "plans_access" ON public.business_plans
  FOR ALL USING (public.can_access_business(business_id));

CREATE POLICY "forecasts_access" ON public.financial_forecasts
  FOR ALL USING (public.can_access_business(business_id));

-- ============================================================
-- SUBSCRIPTIONS AND PAYMENTS
-- ============================================================
CREATE POLICY "subscriptions_own" ON public.subscriptions
  FOR ALL USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "payments_own" ON public.payments
  FOR SELECT USING (user_id = auth.uid() OR public.is_platform_admin());

CREATE POLICY "invoices_own" ON public.invoices
  FOR SELECT USING (user_id = auth.uid() OR public.is_platform_admin());

-- ============================================================
-- AI DATA
-- ============================================================
CREATE POLICY "conversations_own" ON public.ai_conversations
  FOR ALL USING (user_id = auth.uid());

CREATE POLICY "messages_own" ON public.ai_messages
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.ai_conversations WHERE id = conversation_id AND user_id = auth.uid())
  );

CREATE POLICY "feedback_own" ON public.ai_feedback
  FOR ALL USING (user_id = auth.uid());

CREATE POLICY "recommendations_own" ON public.ai_recommendations
  FOR ALL USING (user_id = auth.uid());


-- ============================================
-- 009_audit_logs.sql
-- ============================================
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


-- ============================================
-- 010_admin_portal.sql
-- ============================================
-- Admin portal: staff roles, account suspension, admin RLS, admin RPCs
-- Run order: 10 (depends on 001-009)
--
-- Security fixes included here:
--   * Users could change their own `role` via the profiles_own_update policy
--     (self-promotion to PLATFORM_ADMIN). A trigger now blocks role/suspension
--     changes unless the caller is a platform admin.
--   * Research, AI-config, webhook and country_settings tables had RLS disabled,
--     which exposed them to any client holding the anon key.

-- ============================================================
-- PROFILES: suspension columns
-- ============================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_suspended     BOOLEAN     NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspended_at     TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS suspended_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_profiles_suspended ON public.profiles(is_suspended) WHERE is_suspended;

-- ============================================================
-- ROLE HELPERS
-- ============================================================
CREATE OR REPLACE FUNCTION public.has_any_role(roles public.user_role[], uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = uid AND role = ANY(roles) AND NOT is_suspended
  );
$$;

-- Any staff member (can open the admin portal)
CREATE OR REPLACE FUNCTION public.is_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','RESEARCH_ADMIN','SUPPORT_AGENT']::public.user_role[], uid);
$$;

-- Platform admin or research admin
CREATE OR REPLACE FUNCTION public.is_research_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','RESEARCH_ADMIN']::public.user_role[], uid);
$$;

-- Platform admin or support agent
CREATE OR REPLACE FUNCTION public.is_support_staff(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN','SUPPORT_AGENT']::public.user_role[], uid);
$$;

-- Suspended admins lose admin rights too
CREATE OR REPLACE FUNCTION public.is_platform_admin(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_any_role(ARRAY['PLATFORM_ADMIN']::public.user_role[], uid);
$$;

-- ============================================================
-- PROFILES: block privilege escalation
-- ============================================================
-- auth.uid() IS NULL means SQL editor / service role / signup trigger: allowed.
CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.role := 'INDIVIDUAL_USER';
    NEW.is_suspended := false;
    NEW.suspended_at := NULL;
    NEW.suspended_reason := NULL;
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended
     OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
     OR NEW.suspended_reason IS DISTINCT FROM OLD.suspended_reason THEN
    RAISE EXCEPTION 'Only platform admins can change roles or suspension status'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_guard_privileges ON public.profiles;
CREATE TRIGGER profiles_guard_privileges
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileges();

DROP POLICY IF EXISTS "profiles_own_read" ON public.profiles;
CREATE POLICY "profiles_own_read" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_staff());

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update" ON public.profiles
  FOR UPDATE USING (public.is_platform_admin());

-- ============================================================
-- SUPPORT READ ACCESS (organizations, businesses, billing)
-- ============================================================
DROP POLICY IF EXISTS "orgs_support_read" ON public.organizations;
CREATE POLICY "orgs_support_read" ON public.organizations
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "org_members_support_read" ON public.organization_members;
CREATE POLICY "org_members_support_read" ON public.organization_members
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "businesses_support_read" ON public.businesses;
CREATE POLICY "businesses_support_read" ON public.businesses
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "subscriptions_support_read" ON public.subscriptions;
CREATE POLICY "subscriptions_support_read" ON public.subscriptions
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "payments_support_read" ON public.payments;
CREATE POLICY "payments_support_read" ON public.payments
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "payments_admin_update" ON public.payments;
CREATE POLICY "payments_admin_update" ON public.payments
  FOR UPDATE USING (public.is_platform_admin());

DROP POLICY IF EXISTS "invoices_support_read" ON public.invoices;
CREATE POLICY "invoices_support_read" ON public.invoices
  FOR SELECT USING (public.is_support_staff());

DROP POLICY IF EXISTS "ai_feedback_admin_read" ON public.ai_feedback;
CREATE POLICY "ai_feedback_admin_read" ON public.ai_feedback
  FOR SELECT USING (public.is_platform_admin());

-- ============================================================
-- REFERENCE DATA: admin write
-- ============================================================
DROP POLICY IF EXISTS "countries_admin_write" ON public.countries;
CREATE POLICY "countries_admin_write" ON public.countries
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "cities_admin_write" ON public.cities;
CREATE POLICY "cities_admin_write" ON public.cities
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "industries_admin_write" ON public.industries;
CREATE POLICY "industries_admin_write" ON public.industries
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "plans_staff_read" ON public.subscription_plans;
CREATE POLICY "plans_staff_read" ON public.subscription_plans
  FOR SELECT USING (public.is_staff());

DROP POLICY IF EXISTS "plans_admin_write" ON public.subscription_plans;
CREATE POLICY "plans_admin_write" ON public.subscription_plans
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

ALTER TABLE public.country_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "country_settings_public_read" ON public.country_settings;
CREATE POLICY "country_settings_public_read" ON public.country_settings
  FOR SELECT USING (true);
DROP POLICY IF EXISTS "country_settings_admin_write" ON public.country_settings;
CREATE POLICY "country_settings_admin_write" ON public.country_settings
  FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- ============================================================
-- PAYMENT WEBHOOK EVENTS (written by the server with the service role)
-- ============================================================
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "webhooks_admin_read" ON public.payment_webhook_events;
CREATE POLICY "webhooks_admin_read" ON public.payment_webhook_events
  FOR SELECT USING (public.is_platform_admin());

-- ============================================================
-- RESEARCH & KNOWLEDGE
-- ============================================================
ALTER TABLE public.research_sources   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_jobs      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.market_insights    ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "research_sources_staff" ON public.research_sources;
CREATE POLICY "research_sources_staff" ON public.research_sources
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "research_jobs_staff" ON public.research_jobs;
CREATE POLICY "research_jobs_staff" ON public.research_jobs
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "research_documents_staff" ON public.research_documents;
CREATE POLICY "research_documents_staff" ON public.research_documents
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP POLICY IF EXISTS "knowledge_chunks_staff" ON public.knowledge_chunks;
CREATE POLICY "knowledge_chunks_staff" ON public.knowledge_chunks
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

-- Signed-in users may read chunks only from approved, non-quarantined documents
DROP POLICY IF EXISTS "knowledge_chunks_approved_read" ON public.knowledge_chunks;
CREATE POLICY "knowledge_chunks_approved_read" ON public.knowledge_chunks
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.research_documents d
      WHERE d.id = document_id AND d.is_approved AND NOT d.is_quarantined
    )
  );

DROP POLICY IF EXISTS "market_insights_read" ON public.market_insights;
CREATE POLICY "market_insights_read" ON public.market_insights
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "market_insights_staff_write" ON public.market_insights;
CREATE POLICY "market_insights_staff_write" ON public.market_insights
  FOR ALL USING (public.is_research_staff()) WITH CHECK (public.is_research_staff());

DROP TRIGGER IF EXISTS research_sources_updated_at ON public.research_sources;
CREATE TRIGGER research_sources_updated_at BEFORE UPDATE ON public.research_sources
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
DROP TRIGGER IF EXISTS market_insights_updated_at ON public.market_insights;
CREATE TRIGGER market_insights_updated_at BEFORE UPDATE ON public.market_insights
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================
-- AI CONFIGURATION (platform admin writes, research admin reads)
-- ============================================================
ALTER TABLE public.ai_model_versions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_prompt_versions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_evaluation_runs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_update_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_update_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_release_history  ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_model_versions','ai_prompt_versions','ai_evaluation_runs',
                           'ai_update_proposals','ai_update_approvals','ai_release_history'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_staff_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.is_research_staff())',
                   t || '_staff_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin())',
                   t || '_admin_write', t);
  END LOOP;
END $$;

-- Model/prompt rows are versioned records: content is never edited in place.
-- Only activation fields may change after insert.
CREATE OR REPLACE FUNCTION public.guard_ai_version_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ai_model_versions' THEN
    IF NEW.version_name IS DISTINCT FROM OLD.version_name
       OR NEW.provider IS DISTINCT FROM OLD.provider
       OR NEW.model_id IS DISTINCT FROM OLD.model_id
       OR NEW.embedding_model IS DISTINCT FROM OLD.embedding_model
       OR NEW.configuration IS DISTINCT FROM OLD.configuration THEN
      RAISE EXCEPTION 'Model versions are immutable; create a new version instead';
    END IF;
  ELSE
    IF NEW.name IS DISTINCT FROM OLD.name
       OR NEW.prompt_type IS DISTINCT FROM OLD.prompt_type
       OR NEW.content IS DISTINCT FROM OLD.content
       OR NEW.variables IS DISTINCT FROM OLD.variables THEN
      RAISE EXCEPTION 'Prompt versions are immutable; create a new version instead';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ai_model_versions_immutable ON public.ai_model_versions;
CREATE TRIGGER ai_model_versions_immutable BEFORE UPDATE ON public.ai_model_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_version_immutable();

DROP TRIGGER IF EXISTS ai_prompt_versions_immutable ON public.ai_prompt_versions;
CREATE TRIGGER ai_prompt_versions_immutable BEFORE UPDATE ON public.ai_prompt_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_ai_version_immutable();

-- Atomically switch the active model and record the release
CREATE OR REPLACE FUNCTION public.admin_activate_model_version(p_version_id UUID, p_notes TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_previous UUID;
  v_name TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT version_name INTO v_name FROM public.ai_model_versions WHERE id = p_version_id;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Model version not found';
  END IF;

  SELECT id INTO v_previous FROM public.ai_model_versions
  WHERE is_active AND id <> p_version_id LIMIT 1;

  UPDATE public.ai_model_versions
     SET is_active = false, deactivated_at = now()
   WHERE is_active AND id <> p_version_id;

  UPDATE public.ai_model_versions
     SET is_active = true, activated_at = now(), deactivated_at = NULL
   WHERE id = p_version_id;

  INSERT INTO public.ai_release_history (release_name, model_version_id, previous_version_id, notes)
  VALUES (v_name, p_version_id, v_previous, p_notes);

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.model.activate', p_version_id::text, 'ai_model_version',
          jsonb_build_object('previous_version_id', v_previous, 'notes', p_notes));
END;
$$;

-- Atomically switch the active prompt for one prompt_type
CREATE OR REPLACE FUNCTION public.admin_activate_prompt_version(p_version_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_type TEXT;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT prompt_type INTO v_type FROM public.ai_prompt_versions WHERE id = p_version_id;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'Prompt version not found';
  END IF;

  UPDATE public.ai_prompt_versions SET is_active = false
   WHERE prompt_type = v_type AND is_active AND id <> p_version_id;

  UPDATE public.ai_prompt_versions SET is_active = true, activated_at = now()
   WHERE id = p_version_id;

  INSERT INTO public.admin_actions (admin_id, action_type, target_id, target_type, details)
  VALUES (auth.uid(), 'ai.prompt.activate', p_version_id::text, 'ai_prompt_version',
          jsonb_build_object('prompt_type', v_type));
END;
$$;

-- ============================================================
-- ADMIN ACTIONS: every staff member logs their own actions; platform admins read all
-- ============================================================
DROP POLICY IF EXISTS "admin_actions_admin_only" ON public.admin_actions;
DROP POLICY IF EXISTS "admin_actions_staff_insert" ON public.admin_actions;
CREATE POLICY "admin_actions_staff_insert" ON public.admin_actions
  FOR INSERT WITH CHECK (public.is_staff() AND admin_id = auth.uid());
DROP POLICY IF EXISTS "admin_actions_read" ON public.admin_actions;
CREATE POLICY "admin_actions_read" ON public.admin_actions
  FOR SELECT USING (public.is_platform_admin() OR admin_id = auth.uid());

-- ============================================================
-- ADMIN RPCs
-- ============================================================

-- User directory with email from auth.users (support + platform admins)
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_search TEXT DEFAULT NULL,
  p_role   public.user_role DEFAULT NULL,
  p_limit  INTEGER DEFAULT 50,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  email TEXT,
  full_name TEXT,
  phone TEXT,
  role public.user_role,
  country_code VARCHAR(3),
  onboarding_completed BOOLEAN,
  is_suspended BOOLEAN,
  suspended_reason TEXT,
  created_at TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ,
  business_count BIGINT,
  total_count BIGINT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
BEGIN
  IF NOT public.is_support_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id, u.email::TEXT, p.full_name, p.phone, p.role, p.country_code,
         p.onboarding_completed, p.is_suspended, p.suspended_reason,
         p.created_at, u.last_sign_in_at,
         (SELECT count(*) FROM public.businesses b WHERE b.owner_id = p.id),
         count(*) OVER ()
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
   WHERE (p_role IS NULL OR p.role = p_role)
     AND (p_search IS NULL OR p_search = ''
          OR p.full_name ILIKE '%' || p_search || '%'
          OR u.email ILIKE '%' || p_search || '%'
          OR p.phone ILIKE '%' || p_search || '%')
   ORDER BY p.created_at DESC
   LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0);
END;
$$;

-- Platform-wide counters for the overview (aggregates only, no private rows)
CREATE OR REPLACE FUNCTION public.admin_platform_stats()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result JSONB;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'users_total',          (SELECT count(*) FROM public.profiles),
    'users_new_30d',        (SELECT count(*) FROM public.profiles WHERE created_at > now() - interval '30 days'),
    'users_suspended',      (SELECT count(*) FROM public.profiles WHERE is_suspended),
    'staff_total',          (SELECT count(*) FROM public.profiles WHERE role IN ('PLATFORM_ADMIN','RESEARCH_ADMIN','SUPPORT_AGENT')),
    'businesses_total',     (SELECT count(*) FROM public.businesses),
    'businesses_active',    (SELECT count(*) FROM public.businesses WHERE status = 'ACTIVE'),
    'businesses_pending',   (SELECT count(*) FROM public.businesses WHERE status = 'PENDING'),
    'organizations_total',  (SELECT count(*) FROM public.organizations),
    'subscriptions_active', (SELECT count(*) FROM public.subscriptions WHERE status IN ('ACTIVE','TRIAL')),
    'subscriptions_past_due', (SELECT count(*) FROM public.subscriptions WHERE status = 'PAST_DUE'),
    'revenue_30d_rwf',      (SELECT COALESCE(sum(amount), 0) FROM public.payments
                              WHERE status = 'COMPLETED' AND currency = 'RWF'
                                AND created_at > now() - interval '30 days'),
    'revenue_total_rwf',    (SELECT COALESCE(sum(amount), 0) FROM public.payments
                              WHERE status = 'COMPLETED' AND currency = 'RWF'),
    'payments_failed_30d',  (SELECT count(*) FROM public.payments
                              WHERE status = 'FAILED' AND created_at > now() - interval '30 days'),
    'webhooks_unprocessed', (SELECT count(*) FROM public.payment_webhook_events WHERE NOT processed),
    'sources_pending',      (SELECT count(*) FROM public.research_sources WHERE status = 'PENDING_REVIEW'),
    'sources_error',        (SELECT count(*) FROM public.research_sources WHERE status = 'ERROR'),
    'jobs_running',         (SELECT count(*) FROM public.research_jobs WHERE status IN ('PENDING','RUNNING')),
    'jobs_failed_7d',       (SELECT count(*) FROM public.research_jobs
                              WHERE status = 'FAILED' AND created_at > now() - interval '7 days'),
    'documents_pending',    (SELECT count(*) FROM public.research_documents WHERE NOT is_approved AND NOT is_quarantined),
    'knowledge_chunks',     (SELECT count(*) FROM public.knowledge_chunks),
    'ai_conversations_30d', (SELECT count(*) FROM public.ai_conversations WHERE created_at > now() - interval '30 days'),
    'ai_messages_30d',      (SELECT count(*) FROM public.ai_messages WHERE created_at > now() - interval '30 days'),
    'ai_avg_rating_30d',    (SELECT round(avg(rating)::numeric, 2) FROM public.ai_feedback
                              WHERE rating IS NOT NULL AND created_at > now() - interval '30 days'),
    'ai_proposals_pending', (SELECT count(*) FROM public.ai_update_proposals WHERE status = 'PENDING'),
    'active_model',         (SELECT jsonb_build_object('version_name', version_name, 'model_id', model_id)
                               FROM public.ai_model_versions WHERE is_active LIMIT 1)
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(TEXT, public.user_role, INTEGER, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_platform_stats() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_activate_model_version(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_activate_prompt_version(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(TEXT, public.user_role, INTEGER, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_platform_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activate_model_version(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activate_prompt_version(UUID) TO authenticated;

-- ============================================================
-- BOOTSTRAP: make yourself the first platform admin (run once, manually)
-- ============================================================
-- UPDATE public.profiles SET role = 'PLATFORM_ADMIN'
--  WHERE id = (SELECT id FROM auth.users WHERE email = 'you@example.com');


-- ============================================
-- seed.sql
-- ============================================
-- BIZMIND AI — Rwanda Seed Data
-- Run after all migrations

-- ============================================================
-- COUNTRIES
-- ============================================================
INSERT INTO public.countries (code, name, currency_code, currency_symbol, flag_emoji, is_active, sort_order) VALUES
  ('RW', 'Rwanda', 'RWF', 'RWF', '🇷🇼', true, 1),
  ('KE', 'Kenya', 'KES', 'KSh', '🇰🇪', false, 2),
  ('UG', 'Uganda', 'UGX', 'USh', '🇺🇬', false, 3),
  ('TZ', 'Tanzania', 'TZS', 'TSh', '🇹🇿', false, 4),
  ('NG', 'Nigeria', 'NGN', '₦', '🇳🇬', false, 5),
  ('GH', 'Ghana', 'GHS', '₵', '🇬🇭', false, 6)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  currency_code = EXCLUDED.currency_code,
  currency_symbol = EXCLUDED.currency_symbol,
  flag_emoji = EXCLUDED.flag_emoji;

-- ============================================================
-- RWANDA DISTRICTS / CITIES
-- ============================================================
INSERT INTO public.cities (country_code, name, district, is_active) VALUES
  -- Kigali
  ('RW', 'Kigali', 'Kigali City', true),
  ('RW', 'Nyarugenge', 'Kigali City', true),
  ('RW', 'Gasabo', 'Kigali City', true),
  ('RW', 'Kicukiro', 'Kigali City', true),
  -- Northern Province
  ('RW', 'Musanze', 'Northern Province', true),
  ('RW', 'Gicumbi', 'Northern Province', true),
  ('RW', 'Rulindo', 'Northern Province', true),
  ('RW', 'Gakenke', 'Northern Province', true),
  ('RW', 'Burera', 'Northern Province', true),
  -- Southern Province
  ('RW', 'Huye', 'Southern Province', true),
  ('RW', 'Muhanga', 'Southern Province', true),
  ('RW', 'Nyanza', 'Southern Province', true),
  ('RW', 'Ruhango', 'Southern Province', true),
  ('RW', 'Kamonyi', 'Southern Province', true),
  ('RW', 'Nyamagabe', 'Southern Province', true),
  ('RW', 'Nyaruguru', 'Southern Province', true),
  ('RW', 'Gisagara', 'Southern Province', true),
  -- Eastern Province
  ('RW', 'Rwamagana', 'Eastern Province', true),
  ('RW', 'Kayonza', 'Eastern Province', true),
  ('RW', 'Ngoma', 'Eastern Province', true),
  ('RW', 'Kirehe', 'Eastern Province', true),
  ('RW', 'Bugesera', 'Eastern Province', true),
  ('RW', 'Gatsibo', 'Eastern Province', true),
  ('RW', 'Nyagatare', 'Eastern Province', true),
  -- Western Province
  ('RW', 'Rubavu', 'Western Province', true),
  ('RW', 'Rusizi', 'Western Province', true),
  ('RW', 'Nyamasheke', 'Western Province', true),
  ('RW', 'Karongi', 'Western Province', true),
  ('RW', 'Rutsiro', 'Western Province', true),
  ('RW', 'Ngororero', 'Western Province', true)
ON CONFLICT DO NOTHING;

-- ============================================================
-- INDUSTRIES (Rwanda-specific and global)
-- ============================================================

-- Top-level industries (global)
INSERT INTO public.industries (name, slug, description, country_code, icon, sort_order) VALUES
  ('Agriculture & Farming', 'agriculture', 'Crop farming, livestock, agro-processing', NULL, '🌾', 1),
  ('Food & Beverages', 'food-beverages', 'Restaurants, cafes, food processing, catering', NULL, '🍽️', 2),
  ('Retail & Trading', 'retail-trading', 'Shops, supermarkets, wholesale, import/export', NULL, '🛒', 3),
  ('Technology & ICT', 'technology', 'Software, hardware, mobile apps, IT services', NULL, '💻', 4),
  ('Healthcare & Pharma', 'healthcare', 'Clinics, pharmacies, health products', NULL, '🏥', 5),
  ('Education & Training', 'education', 'Schools, tutoring, professional training', NULL, '📚', 6),
  ('Construction & Real Estate', 'construction', 'Building, property development, architecture', NULL, '🏗️', 7),
  ('Transport & Logistics', 'transport', 'Freight, taxi services, delivery, storage', NULL, '🚛', 8),
  ('Tourism & Hospitality', 'tourism', 'Hotels, lodges, tourism operators, travel', NULL, '🏨', 9),
  ('Finance & Insurance', 'finance', 'Microfinance, insurance, financial services', NULL, '💰', 10),
  ('Manufacturing', 'manufacturing', 'Industrial production, crafts, assembly', NULL, '🏭', 11),
  ('Beauty & Personal Care', 'beauty', 'Salons, spas, cosmetics, barber shops', NULL, '💄', 12),
  ('Arts, Crafts & Culture', 'arts-crafts', 'Artwork, crafts, cultural products, music', NULL, '🎨', 13),
  ('Energy & Environment', 'energy', 'Solar, clean energy, waste management', NULL, '⚡', 14),
  ('Media & Communications', 'media', 'Journalism, advertising, marketing', NULL, '📡', 15),
  ('Legal & Professional Services', 'legal', 'Law, accounting, consulting', NULL, '⚖️', 16),
  ('Non-Profit & Social Enterprise', 'nonprofit', 'NGOs, community organizations', NULL, '🤝', 17)
ON CONFLICT (slug, country_code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  icon = EXCLUDED.icon;

-- Rwanda-specific agriculture sub-sectors
INSERT INTO public.industries (name, slug, description, parent_id, country_code, icon, sort_order)
SELECT
  sub.name, sub.slug, sub.description,
  p.id as parent_id, 'RW', sub.icon, sub.sort_order
FROM (VALUES
  ('Coffee Production', 'coffee-rw', 'Rwanda specialty coffee farming and processing', '☕', 1),
  ('Tea Production', 'tea-rw', 'Tea plantation and processing', '🍵', 2),
  ('Horticulture', 'horticulture-rw', 'Vegetables, flowers, fruits for export', '🌿', 3),
  ('Dairy Farming', 'dairy-rw', 'Milk production and dairy products', '🐄', 4),
  ('Poultry', 'poultry-rw', 'Chicken, eggs, broiler farming', '🐔', 5)
) AS sub(name, slug, description, icon, sort_order)
JOIN public.industries p ON p.slug = 'agriculture' AND p.country_code IS NULL
ON CONFLICT DO NOTHING;

-- ============================================================
-- SUBSCRIPTION PLANS
-- ============================================================
INSERT INTO public.subscription_plans (name, slug, description, price_rwf, interval, features, limits, sort_order) VALUES
  (
    'Free',
    'free',
    'Get started with basic business intelligence tools',
    0,
    'monthly',
    '["Business discovery (3/month)", "Basic market research", "1 business profile", "AI advisor (10 messages/day)", "Community support"]',
    '{"businesses": 1, "ai_messages_per_day": 10, "business_ideas_per_month": 3, "storage_mb": 100}',
    1
  ),
  (
    'Starter',
    'starter',
    'For early-stage entrepreneurs building their first business',
    5000,
    'monthly',
    '["Business discovery (unlimited)", "Full market research", "3 business profiles", "AI advisor (100 messages/day)", "Business plan generator", "Financial calculator", "Email support"]',
    '{"businesses": 3, "ai_messages_per_day": 100, "business_ideas_per_month": -1, "storage_mb": 1000}',
    2
  ),
  (
    'Professional',
    'professional',
    'For growing businesses that need advanced intelligence',
    15000,
    'monthly',
    '["Everything in Starter", "10 business profiles", "Competitor analysis", "Advanced financial forecasts", "AI advisor (500 messages/day)", "Business management (sales, inventory)", "Priority support", "PDF export"]',
    '{"businesses": 10, "ai_messages_per_day": 500, "business_ideas_per_month": -1, "storage_mb": 10000}',
    3
  ),
  (
    'Business',
    'business',
    'For established businesses and teams managing multiple ventures',
    40000,
    'monthly',
    '["Everything in Professional", "Unlimited businesses", "Team collaboration", "Research API access", "Custom AI training data", "Dedicated account manager", "24/7 priority support", "White-label reports"]',
    '{"businesses": -1, "ai_messages_per_day": -1, "business_ideas_per_month": -1, "storage_mb": 100000}',
    4
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_rwf = EXCLUDED.price_rwf,
  features = EXCLUDED.features,
  limits = EXCLUDED.limits;

-- ============================================================
-- RWANDA COUNTRY SETTINGS
-- ============================================================
INSERT INTO public.country_settings (country_code, setting_key, setting_value) VALUES
  ('RW', 'default_language', 'en'),
  ('RW', 'supported_languages', '["en", "rw", "fr"]'),
  ('RW', 'tax_rate', '18'),
  ('RW', 'tax_name', 'VAT'),
  ('RW', 'rdb_registration_required', 'true'),
  ('RW', 'mobile_money_providers', '["MTN_MOMO_RW", "AIRTEL_MONEY_RW"]'),
  ('RW', 'business_registration_body', 'Rwanda Development Board (RDB)'),
  ('RW', 'central_bank', 'National Bank of Rwanda (BNR)'),
  ('RW', 'statistics_body', 'National Institute of Statistics of Rwanda (NISR)'),
  ('RW', 'trade_ministry', 'Ministry of Trade and Industry (MINICOM)')
ON CONFLICT (country_code, setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value;

-- ============================================================
-- INITIAL AI MODEL VERSION RECORD
-- ============================================================
INSERT INTO public.ai_model_versions (version_name, provider, model_id, embedding_model, configuration, is_active, notes)
VALUES (
  'v1.0.0-gpt4o',
  'openai',
  'gpt-4o',
  'text-embedding-3-small',
  '{"temperature": 0.7, "max_tokens": 4096, "top_p": 1}',
  true,
  'Initial production model — BIZMIND AI launch version'
)
ON CONFLICT DO NOTHING;
