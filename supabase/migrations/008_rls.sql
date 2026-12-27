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
