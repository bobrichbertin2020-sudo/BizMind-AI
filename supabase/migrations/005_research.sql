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
