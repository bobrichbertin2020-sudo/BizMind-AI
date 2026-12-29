-- ============================================================
-- 033: Notifications by email
--   * Each new notification is marked email_status = 'pending' when the user
--     wants it by email too (Settings → Notifications, keys "email_<kind>").
--     Account, security and payment notices always go by email.
--   * Admin messages go by email only when the admin ticks "Also send by email".
--   * Every minute pg_cron calls the website (/api/cron/notification-emails),
--     which writes the email in the user's language and sends it. The call is
--     made only when something is waiting. The website address and the cron
--     secret are kept in Supabase Vault (names: app_url, cron_secret), never in
--     this file.
--   * Emails not sent within 2 days, or already read in the app, are skipped.
-- Safe to re-run.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS pg_net;

-- ---------- Columns ----------
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_status TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_attempts SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_claimed_at TIMESTAMPTZ;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_email_status_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_email_status_check
  CHECK (email_status IS NULL OR email_status IN ('pending', 'sending', 'sent', 'failed', 'skipped'));
CREATE INDEX IF NOT EXISTS idx_notifications_email_queue ON public.notifications(created_at)
  WHERE email_status IN ('pending', 'sending');

ALTER TABLE public.notification_broadcasts ADD COLUMN IF NOT EXISTS send_email BOOLEAN NOT NULL DEFAULT false;

-- ---------- Does this user want this kind by email? ----------
CREATE OR REPLACE FUNCTION public.wants_notification_email(p_user UUID, p_type TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.notification_category(p_type) IN ('account', 'staff') THEN true
    ELSE COALESCE((SELECT notification_prefs ->> ('email_' || public.notification_category(p_type)) FROM public.profiles WHERE id = p_user), 'true') <> 'false'
  END;
$$;
REVOKE ALL ON FUNCTION public.wants_notification_email(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- Mark new notifications for email ----------
CREATE OR REPLACE FUNCTION public.notifications_mark_email()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b RECORD;
BEGIN
  IF NEW.email_status IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.broadcast_id IS NOT NULL THEN
    SELECT send_email, audience INTO b FROM public.notification_broadcasts WHERE id = NEW.broadcast_id;
    -- One-person messages with email ticked always go; messages to many respect the user's choice
    IF COALESCE(b.send_email, false)
       AND (b.audience = 'user' OR public.wants_notification_email(NEW.user_id, NEW.type)) THEN
      NEW.email_status := 'pending';
    END IF;
  ELSIF public.wants_notification_email(NEW.user_id, NEW.type) THEN
    NEW.email_status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS notifications_mark_email ON public.notifications;
CREATE TRIGGER notifications_mark_email BEFORE INSERT ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.notifications_mark_email();

-- ---------- The sender takes a batch (website, service role) ----------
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
         u.email::TEXT, p.full_name, p.language
    FROM claimed c
    JOIN auth.users u ON u.id = c.user_id
    LEFT JOIN public.profiles p ON p.id = c.user_id
   ORDER BY c.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_emails(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(INTEGER) TO service_role;

-- The sender reports back: sent, or failed (tried again up to 3 times)
CREATE OR REPLACE FUNCTION public.finish_notification_emails(p_sent UUID[], p_failed UUID[], p_skipped UUID[])
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.notifications SET email_status = 'sent', emailed_at = now()
   WHERE id = ANY (COALESCE(p_sent, '{}')) AND email_status = 'sending';
  UPDATE public.notifications SET email_status = 'skipped'
   WHERE id = ANY (COALESCE(p_skipped, '{}')) AND email_status = 'sending';
  UPDATE public.notifications
     SET email_status = CASE WHEN email_attempts >= 3 THEN 'failed' ELSE 'pending' END
   WHERE id = ANY (COALESCE(p_failed, '{}')) AND email_status = 'sending';
END;
$$;
REVOKE ALL ON FUNCTION public.finish_notification_emails(UUID[], UUID[], UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_notification_emails(UUID[], UUID[], UUID[]) TO service_role;

-- ---------- Wake the sender when something is waiting ----------
CREATE OR REPLACE FUNCTION public.kick_notification_emails()
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_url TEXT; v_secret TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.notifications WHERE email_status IN ('pending', 'sending')) THEN RETURN; END IF;
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'app_url';
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret';
  IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;
  PERFORM net.http_get(
    url := rtrim(v_url, '/') || '/api/cron/notification-emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 55000
  );
END;
$$;
REVOKE ALL ON FUNCTION public.kick_notification_emails() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule('notification-emails') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'notification-emails');
  PERFORM cron.schedule('notification-emails', '* * * * *', 'SELECT public.kick_notification_emails()');
END $$;

-- ---------- Admin history: how many read, how many emailed ----------
DROP FUNCTION IF EXISTS public.broadcast_read_counts();
CREATE FUNCTION public.broadcast_read_counts()
RETURNS TABLE (broadcast_id UUID, read_count BIGINT, email_count BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT n.broadcast_id,
         count(*) FILTER (WHERE n.read_at IS NOT NULL),
         count(*) FILTER (WHERE n.email_status = 'sent')
    FROM public.notifications n
   WHERE n.broadcast_id IS NOT NULL AND public.is_staff()
   GROUP BY n.broadcast_id;
$$;
REVOKE ALL ON FUNCTION public.broadcast_read_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.broadcast_read_counts() TO authenticated;
