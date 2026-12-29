-- ============================================================
-- 034: Fix claim_notification_emails (033): profiles.language is VARCHAR,
--      so the returned columns are cast to TEXT. Safe to re-run.
-- ============================================================

CREATE OR REPLACE FUNCTION public.claim_notification_emails(p_limit INTEGER DEFAULT 40)
RETURNS TABLE (
  id UUID, user_id UUID, type TEXT, data JSONB, link TEXT, created_at TIMESTAMPTZ,
  email TEXT, full_name TEXT, language TEXT
) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Too old, already read in the app, or the user is suspended: don't email
  UPDATE public.notifications n SET email_status = 'skipped'
   WHERE n.email_status IN ('pending', 'sending')
     AND (n.created_at < now() - INTERVAL '2 days'
          OR n.read_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = n.user_id AND p.is_suspended));

  -- A sender that stopped half way: try those again
  UPDATE public.notifications n SET email_status = 'pending'
   WHERE n.email_status = 'sending' AND n.email_claimed_at < now() - INTERVAL '10 minutes';

  RETURN QUERY
  WITH picked AS (
    SELECT q.id FROM public.notifications q
     WHERE q.email_status = 'pending'
     ORDER BY q.created_at
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100))
     FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.notifications n
       SET email_status = 'sending', email_claimed_at = now(), email_attempts = n.email_attempts + 1
      FROM picked WHERE n.id = picked.id
    RETURNING n.id, n.user_id, n.type, n.data, n.link, n.created_at
  )
  SELECT c.id, c.user_id, c.type, c.data, c.link, c.created_at,
         u.email::TEXT, p.full_name::TEXT, p.language::TEXT
    FROM claimed c
    JOIN auth.users u ON u.id = c.user_id
    LEFT JOIN public.profiles p ON p.id = c.user_id
   ORDER BY c.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_emails(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(INTEGER) TO service_role;
