-- ============================================================
-- 024: Owners can always read their own business
-- can_access_business() looks the business up in its own table, so a row
-- that is still being inserted isn't visible to it yet: INSERT ... RETURNING
-- (supabase .insert().select()) failed RLS for every non-admin user.
-- A direct owner check has no such lookup. Safe to re-run.
-- ============================================================
DROP POLICY IF EXISTS "businesses_owner_read" ON public.businesses;
CREATE POLICY "businesses_owner_read" ON public.businesses
  FOR SELECT USING (owner_id = auth.uid());
