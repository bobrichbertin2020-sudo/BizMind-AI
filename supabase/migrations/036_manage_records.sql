-- ============================================================
-- 036: Managing records
--   * Owners can delete their own businesses (everything under a business is
--     deleted with it; chats and ideas are kept and unlinked).
--   * Owners can only switch their business between Active and Archived
--     (INACTIVE). Pending and Suspended are for platform admins: before this,
--     a suspended business could make itself active again. Owners can't hand
--     a business to someone else either.
--   * admin_delete_user(): platform admins delete a user account and its data.
--     Refused for staff, for yourself, and for users with payment or invoice
--     records (suspend those instead, so money records are never lost).
-- Safe to re-run.
-- ============================================================

-- ---------- Owners can delete their businesses ----------
DROP POLICY IF EXISTS "businesses_owner_delete" ON public.businesses;
CREATE POLICY "businesses_owner_delete" ON public.businesses
  FOR DELETE USING (owner_id = auth.uid() OR public.is_platform_admin());
GRANT DELETE ON public.businesses TO authenticated;

-- An idea that became this business goes back to "planning" when the business is deleted
CREATE OR REPLACE FUNCTION public.businesses_before_delete()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.business_ideas SET status = 'PLANNING', business_id = NULL
   WHERE business_id = OLD.id AND status = 'STARTED';
  RETURN OLD;
END;
$$;
DROP TRIGGER IF EXISTS businesses_before_delete ON public.businesses;
CREATE TRIGGER businesses_before_delete BEFORE DELETE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_before_delete();

-- ---------- What owners may change ----------
CREATE OR REPLACE FUNCTION public.businesses_guard_update()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- The system (service role, scheduled jobs) and platform admins may change anything
  IF auth.uid() IS NULL OR public.is_platform_admin() THEN RETURN NEW; END IF;

  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
    RAISE EXCEPTION 'You can''t change who owns a business';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status NOT IN ('ACTIVE', 'INACTIVE') OR NEW.status NOT IN ('ACTIVE', 'INACTIVE') THEN
      RAISE EXCEPTION 'Only BizMind can change the status of a business that is pending or suspended';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS businesses_guard_update ON public.businesses;
CREATE TRIGGER businesses_guard_update BEFORE UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.businesses_guard_update();

-- ---------- Platform admins: delete a user account ----------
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

  -- The user's own businesses, with everything under them
  SELECT count(*) INTO v_businesses FROM public.businesses WHERE owner_id = p_user;
  DELETE FROM public.businesses WHERE owner_id = p_user;

  -- Records they added to other people's businesses can't be removed silently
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
