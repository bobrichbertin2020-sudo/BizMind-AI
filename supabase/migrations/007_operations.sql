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
