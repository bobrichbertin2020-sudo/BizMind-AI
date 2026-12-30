-- ============================================================
-- 037: Money & Finance
--   * Cost types (expense_categories) for money in and money out, with a
--     default list for every business, old and new
--   * A transaction can only use a cost type of its own business
--   * Saved forecasts for ideas as well as businesses
-- Safe to re-run.
-- ============================================================

-- ---------- Cost types ----------
ALTER TABLE public.expense_categories
  ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT 'EXPENSE',
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DO $$ BEGIN
  ALTER TABLE public.expense_categories
    ADD CONSTRAINT expense_categories_applies_to_check CHECK (applies_to IN ('INCOME', 'EXPENSE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_expense_categories_name
  ON public.expense_categories (business_id, applies_to, lower(name));
CREATE INDEX IF NOT EXISTS idx_transactions_category ON public.transactions(category_id);

DROP TRIGGER IF EXISTS expense_categories_updated_at ON public.expense_categories;
CREATE TRIGGER expense_categories_updated_at BEFORE UPDATE ON public.expense_categories
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Default list (added only when the business has none of that kind yet)
CREATE OR REPLACE FUNCTION public.seed_expense_categories(p_business UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.expense_categories WHERE business_id = p_business AND applies_to = 'EXPENSE') THEN
    INSERT INTO public.expense_categories (business_id, name, applies_to, sort_order)
    SELECT p_business, n, 'EXPENSE', o FROM unnest(ARRAY[
      'Stock & supplies', 'Rent', 'Salaries & wages', 'Transport', 'Electricity & water',
      'Phone & internet', 'Taxes & fees', 'Equipment & repairs', 'Marketing', 'Other costs'
    ]) WITH ORDINALITY AS t(n, o)
    ON CONFLICT DO NOTHING;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.expense_categories WHERE business_id = p_business AND applies_to = 'INCOME') THEN
    INSERT INTO public.expense_categories (business_id, name, applies_to, sort_order)
    SELECT p_business, n, 'INCOME', o FROM unnest(ARRAY['Sales', 'Services', 'Other income']) WITH ORDINALITY AS t(n, o)
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.seed_expense_categories(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.businesses_seed_categories()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.seed_expense_categories(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS businesses_seed_categories ON public.businesses;
CREATE TRIGGER businesses_seed_categories AFTER INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_seed_categories();

DO $$ DECLARE b RECORD; BEGIN
  FOR b IN SELECT id FROM public.businesses LOOP PERFORM public.seed_expense_categories(b.id); END LOOP;
END $$;

-- A transaction's cost type must belong to the same business and match money in / out
CREATE OR REPLACE FUNCTION public.transactions_check_category()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.expense_categories c
     WHERE c.id = NEW.category_id AND c.business_id = NEW.business_id AND c.applies_to = NEW.type::TEXT
  ) THEN
    RAISE EXCEPTION 'Choose a type from this business''s list';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS transactions_check_category ON public.transactions;
CREATE TRIGGER transactions_check_category BEFORE INSERT OR UPDATE OF category_id, type, business_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.transactions_check_category();

-- ---------- Saved forecasts: for a business or for an idea ----------
ALTER TABLE public.financial_forecasts
  ADD COLUMN IF NOT EXISTS idea_id UUID REFERENCES public.business_ideas(id) ON DELETE CASCADE;
ALTER TABLE public.financial_forecasts ALTER COLUMN business_id DROP NOT NULL;

DO $$ BEGIN
  ALTER TABLE public.financial_forecasts
    ADD CONSTRAINT financial_forecasts_owner_check CHECK ((business_id IS NULL) <> (idea_id IS NULL));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_forecasts_idea ON public.financial_forecasts(idea_id);

DROP POLICY IF EXISTS "forecasts_access" ON public.financial_forecasts;
CREATE POLICY "forecasts_access" ON public.financial_forecasts
  FOR ALL
  USING (
    (business_id IS NOT NULL AND public.can_access_business(business_id))
    OR (idea_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.business_ideas i WHERE i.id = idea_id AND i.user_id = auth.uid()))
  )
  WITH CHECK (
    created_by = auth.uid() AND (
      (business_id IS NOT NULL AND public.can_access_business(business_id))
      OR (idea_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.business_ideas i WHERE i.id = idea_id AND i.user_id = auth.uid()))
    )
  );

-- ---------- Delete account: an idea's forecasts go with the account ----------
CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email TEXT;
  v_role  public.user_role;
  v_name  TEXT;
  v_businesses INTEGER;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Only platform admins can delete accounts'; END IF;
  IF p_user = auth.uid() THEN RAISE EXCEPTION 'You can''t delete your own account here'; END IF;

  SELECT u.email, p.role, p.full_name INTO v_email, v_role, v_name
    FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE u.id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'User not found'; END IF;
  IF v_role IN ('PLATFORM_ADMIN', 'RESEARCH_ADMIN', 'SUPPORT_AGENT') THEN
    RAISE EXCEPTION 'This is a staff account: change its role first';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE user_id = p_user)
     OR EXISTS (SELECT 1 FROM public.invoices WHERE user_id = p_user) THEN
    RAISE EXCEPTION 'This user has payment records, which must be kept: suspend the account instead';
  END IF;
  IF EXISTS (SELECT 1 FROM public.organizations WHERE owner_id = p_user) THEN
    RAISE EXCEPTION 'This user owns an organization: move or delete it first';
  END IF;

  -- The user's own businesses, with everything under them, and their ideas' forecasts
  SELECT count(*) INTO v_businesses FROM public.businesses WHERE owner_id = p_user;
  DELETE FROM public.businesses WHERE owner_id = p_user;
  DELETE FROM public.financial_forecasts
   WHERE idea_id IN (SELECT id FROM public.business_ideas WHERE user_id = p_user);

  -- Records they added to other people's businesses or ideas can't be removed silently
  IF EXISTS (SELECT 1 FROM public.transactions WHERE created_by = p_user)
     OR EXISTS (SELECT 1 FROM public.business_plans WHERE created_by = p_user)
     OR EXISTS (SELECT 1 FROM public.financial_forecasts WHERE created_by = p_user) THEN
    RAISE EXCEPTION 'This user added records to other people''s businesses: suspend the account instead';
  END IF;

  DELETE FROM public.subscriptions WHERE user_id = p_user;

  INSERT INTO public.admin_actions (admin_id, action_type, target_type, target_id, details)
  VALUES (auth.uid(), 'user.delete', 'profile', p_user,
          jsonb_build_object('email', v_email, 'name', v_name, 'role', v_role, 'businesses_deleted', v_businesses));

  -- Everything else (profile, ideas, chats, notifications, ...) goes with the account
  DELETE FROM auth.users WHERE id = p_user;
  RETURN v_email;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_delete_user(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;
