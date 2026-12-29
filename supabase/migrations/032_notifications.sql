-- ============================================================
-- 032: Notifications
--   * notifications: one row per user and notification. The app renders the
--     text from `type` + `data` in the user's language (English, Kinyarwanda,
--     French), so changing language changes old notifications too.
--     Users can read, mark as read and delete their own; they can't create any.
--   * notify(): the only way notifications are created (service role, triggers).
--     Respects the user's choices (profiles.notification_prefs) and dedupe keys.
--   * notification_broadcasts + send_broadcast(): admin messages.
--   * Triggers: welcome, account changes, low stock, staff alerts.
--   * Hourly reminder before an unsaved chat is deleted; daily clean-up.
--   * Realtime: the bell updates live.
-- Safe to re-run.
-- ============================================================

-- ---------- Tables ----------
CREATE TABLE IF NOT EXISTS public.notification_broadcasts (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by     UUID        REFERENCES auth.users(id) ON DELETE SET NULL,
  audience       TEXT        NOT NULL CHECK (audience IN ('all', 'role', 'user')),
  audience_value TEXT,                      -- role name, or user id
  title          JSONB       NOT NULL,      -- {"en": "...", "rw": "...", "fr": "..."} (at least one)
  body           JSONB       NOT NULL,
  link           TEXT,
  recipients     INTEGER     NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type         TEXT        NOT NULL,
  data         JSONB       NOT NULL DEFAULT '{}',
  link         TEXT,
  dedupe_key   TEXT,
  broadcast_id UUID        REFERENCES public.notification_broadcasts(id) ON DELETE CASCADE,
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_dedupe ON public.notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe_key ON public.notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_broadcast ON public.notifications(broadcast_id) WHERE broadcast_id IS NOT NULL;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS notification_prefs JSONB NOT NULL DEFAULT '{}';

-- ---------- Access ----------
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notifications_own_read" ON public.notifications;
CREATE POLICY "notifications_own_read" ON public.notifications FOR SELECT USING (user_id = auth.uid());
DROP POLICY IF EXISTS "notifications_own_update" ON public.notifications;
CREATE POLICY "notifications_own_update" ON public.notifications FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "notifications_own_delete" ON public.notifications;
CREATE POLICY "notifications_own_delete" ON public.notifications FOR DELETE USING (user_id = auth.uid());
-- No insert policy: only notify() / send_broadcast() create notifications.
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT, DELETE ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;

ALTER TABLE public.notification_broadcasts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notification_broadcasts_staff_read" ON public.notification_broadcasts;
CREATE POLICY "notification_broadcasts_staff_read" ON public.notification_broadcasts FOR SELECT USING (public.is_staff());
REVOKE ALL ON public.notification_broadcasts FROM anon, authenticated;
GRANT SELECT ON public.notification_broadcasts TO authenticated;

-- ---------- Which setting each type belongs to ----------
-- account / staff: always on. The others can be switched off in Settings.
CREATE OR REPLACE FUNCTION public.notification_category(p_type TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_type IN ('idea_ready', 'idea_updated') THEN 'ai_tasks'
    WHEN p_type = 'low_stock' THEN 'stock'
    WHEN p_type = 'chat_expiring' THEN 'chats'
    WHEN p_type = 'broadcast' THEN 'news'
    WHEN p_type LIKE 'staff_%' THEN 'staff'
    ELSE 'account'
  END;
$$;

CREATE OR REPLACE FUNCTION public.wants_notification(p_user UUID, p_type TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN public.notification_category(p_type) IN ('account', 'staff') THEN true
    ELSE COALESCE((SELECT notification_prefs ->> public.notification_category(p_type) FROM public.profiles WHERE id = p_user), 'true') <> 'false'
  END;
$$;

-- ---------- Create one notification ----------
CREATE OR REPLACE FUNCTION public.notify(
  p_user   UUID,
  p_type   TEXT,
  p_data   JSONB DEFAULT '{}',
  p_link   TEXT  DEFAULT NULL,
  p_dedupe TEXT  DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF p_user IS NULL OR NOT public.wants_notification(p_user, p_type) THEN RETURN NULL; END IF;
  INSERT INTO public.notifications (user_id, type, data, link, dedupe_key)
  VALUES (p_user, p_type, COALESCE(p_data, '{}'), p_link, p_dedupe)
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.notify(UUID, TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify(UUID, TEXT, JSONB, TEXT, TEXT) TO service_role;

-- Every staff member with one of these roles
CREATE OR REPLACE FUNCTION public.notify_staff(p_roles public.user_role[], p_type TEXT, p_data JSONB, p_link TEXT, p_dedupe TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.profiles WHERE role = ANY (p_roles) AND NOT is_suspended LOOP
    PERFORM public.notify(r.id, p_type, p_data, p_link, p_dedupe);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_staff(public.user_role[], TEXT, JSONB, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

-- ---------- Admin messages ----------
CREATE OR REPLACE FUNCTION public.send_broadcast(p_broadcast UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  b public.notification_broadcasts%ROWTYPE;
  v_count INTEGER;
BEGIN
  SELECT * INTO b FROM public.notification_broadcasts WHERE id = p_broadcast;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found'; END IF;

  INSERT INTO public.notifications (user_id, type, data, link, broadcast_id, dedupe_key)
  SELECT p.id, 'broadcast', jsonb_build_object('title', b.title, 'body', b.body), b.link, b.id, 'broadcast:' || b.id
    FROM public.profiles p
   WHERE NOT p.is_suspended
     AND CASE b.audience
           WHEN 'all'  THEN true
           WHEN 'role' THEN p.role::TEXT = b.audience_value
           WHEN 'user' THEN p.id::TEXT = b.audience_value
         END
     -- A message to one person always arrives; messages to many respect "News from BizMind"
     AND (b.audience = 'user' OR public.wants_notification(p.id, 'broadcast'))
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.notification_broadcasts SET recipients = recipients + v_count WHERE id = b.id;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.send_broadcast(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.send_broadcast(UUID) TO service_role;

-- How many people read each message (Admin → Notifications history)
CREATE OR REPLACE FUNCTION public.broadcast_read_counts()
RETURNS TABLE (broadcast_id UUID, read_count BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT n.broadcast_id, count(*) FILTER (WHERE n.read_at IS NOT NULL)
    FROM public.notifications n
   WHERE n.broadcast_id IS NOT NULL AND public.is_staff()
   GROUP BY n.broadcast_id;
$$;
REVOKE ALL ON FUNCTION public.broadcast_read_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.broadcast_read_counts() TO authenticated;

-- ---------- Triggers ----------
-- Welcome, role changed, suspension lifted
CREATE OR REPLACE FUNCTION public.profiles_notify()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.onboarding_completed AND NOT COALESCE(OLD.onboarding_completed, false) THEN
    PERFORM public.notify(NEW.id, 'welcome', '{}', '/dashboard/chat', 'welcome');
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public.notify(NEW.id, 'account_role', jsonb_build_object('role', NEW.role), '/dashboard', NULL);
  END IF;
  IF OLD.is_suspended AND NOT NEW.is_suspended THEN
    PERFORM public.notify(NEW.id, 'account_unsuspended', '{}', '/dashboard', NULL);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_profiles_notify ON public.profiles;
CREATE TRIGGER trg_profiles_notify AFTER UPDATE OF onboarding_completed, role, is_suspended ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_notify();

-- Low stock: once per item, again only after it was restocked above the reorder level
CREATE OR REPLACE FUNCTION public.inventory_notify()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_owner UUID;
  v_business TEXT;
BEGIN
  IF NEW.is_active AND NEW.reorder_point > 0 AND NEW.quantity_in_stock <= NEW.reorder_point THEN
    SELECT owner_id, name INTO v_owner, v_business FROM public.businesses WHERE id = NEW.business_id;
    PERFORM public.notify(v_owner, 'low_stock',
      jsonb_build_object('item_id', NEW.id, 'item', NEW.name, 'quantity', trim_scale(NEW.quantity_in_stock),
                         'reorder_point', trim_scale(NEW.reorder_point), 'unit', NEW.unit,
                         'business_id', NEW.business_id, 'business', v_business),
      '/dashboard/inventory', 'low_stock:' || NEW.id);
  ELSE
    -- Restocked (or no longer tracked): the next drop gets a new notification
    UPDATE public.notifications SET dedupe_key = NULL WHERE dedupe_key = 'low_stock:' || NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_inventory_notify ON public.inventory_items;
CREATE TRIGGER trg_inventory_notify AFTER INSERT OR UPDATE OF quantity_in_stock, reorder_point, is_active ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.inventory_notify();

-- Staff: research job failed
CREATE OR REPLACE FUNCTION public.research_job_notify()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'FAILED' AND OLD.status IS DISTINCT FROM 'FAILED' THEN
    PERFORM public.notify_staff(ARRAY['PLATFORM_ADMIN', 'RESEARCH_ADMIN']::public.user_role[], 'staff_research_failed',
      jsonb_build_object('job_id', NEW.id, 'error', left(COALESCE(NEW.error_message, ''), 200)),
      '/admin/research', 'research_failed:' || NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_research_job_notify ON public.research_jobs;
CREATE TRIGGER trg_research_job_notify AFTER UPDATE OF status ON public.research_jobs
  FOR EACH ROW EXECUTE FUNCTION public.research_job_notify();

-- Staff: the AI review proposed a change
CREATE OR REPLACE FUNCTION public.ai_proposal_notify()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'PENDING' THEN
    PERFORM public.notify_staff(ARRAY['PLATFORM_ADMIN']::public.user_role[], 'staff_ai_proposal',
      jsonb_build_object('proposal_id', NEW.id, 'proposal_type', NEW.proposal_type),
      '/admin/ai', 'ai_proposal:' || NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_ai_proposal_notify ON public.ai_update_proposals;
CREATE TRIGGER trg_ai_proposal_notify AFTER INSERT ON public.ai_update_proposals
  FOR EACH ROW EXECUTE FUNCTION public.ai_proposal_notify();

-- A chat saved as an idea is no longer going to be deleted: drop its reminder
CREATE OR REPLACE FUNCTION public.idea_saved_clear_reminder()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.conversation_id IS NOT NULL THEN
    DELETE FROM public.notifications WHERE type = 'chat_expiring' AND data ->> 'conversation_id' = NEW.conversation_id::TEXT;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_idea_saved_clear_reminder ON public.business_ideas;
CREATE TRIGGER trg_idea_saved_clear_reminder AFTER INSERT ON public.business_ideas
  FOR EACH ROW EXECUTE FUNCTION public.idea_saved_clear_reminder();

-- ---------- Unsaved chats: reminder ~8 hours before deletion ----------
-- Same rules as purge_unsaved_conversations (015). One reminder per quiet period.
CREATE OR REPLACE FUNCTION public.remind_expiring_chats()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
  v_count INTEGER := 0;
BEGIN
  FOR r IN
    SELECT c.id, c.user_id, c.title, c.updated_at FROM public.ai_conversations c
     WHERE c.updated_at < now() - INTERVAL '40 hours'
       AND c.updated_at > now() - INTERVAL '47 hours'
       AND c.idea_id IS NULL AND c.business_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.business_ideas i WHERE i.conversation_id = c.id)
       AND EXISTS (SELECT 1 FROM public.ai_messages m WHERE m.conversation_id = c.id AND m.role = 'user')
  LOOP
    IF public.notify(r.user_id, 'chat_expiring',
         jsonb_build_object('conversation_id', r.id, 'title', r.title,
                            'deletes_at', r.updated_at + INTERVAL '48 hours'),
         '/dashboard/chat/' || r.id,
         'chat_expiring:' || r.id || ':' || floor(extract(epoch FROM r.updated_at))::BIGINT) IS NOT NULL THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.remind_expiring_chats() FROM PUBLIC, anon, authenticated;

-- Deleting old chats also removes their reminders (same rules as 015)
CREATE OR REPLACE FUNCTION public.purge_unsaved_conversations(p_older_than INTERVAL DEFAULT INTERVAL '48 hours')
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  WITH gone AS (
    DELETE FROM public.ai_conversations c
     WHERE c.updated_at < now() - p_older_than
       AND c.idea_id IS NULL
       AND c.business_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.business_ideas i WHERE i.conversation_id = c.id)
    RETURNING c.id
  ), reminders AS (
    DELETE FROM public.notifications n
     WHERE n.type = 'chat_expiring' AND n.data ->> 'conversation_id' IN (SELECT id::TEXT FROM gone)
  )
  SELECT count(*) INTO v_deleted FROM gone;
  RETURN v_deleted;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_unsaved_conversations(INTERVAL) FROM PUBLIC, anon, authenticated;

-- ---------- Clean-up: read after 90 days, everything after 180 ----------
CREATE OR REPLACE FUNCTION public.cleanup_notifications()
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count INTEGER;
BEGIN
  DELETE FROM public.notifications
   WHERE (read_at IS NOT NULL AND created_at < now() - INTERVAL '90 days')
      OR created_at < now() - INTERVAL '180 days';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.cleanup_notifications() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('chat-expiry-reminders', 'cleanup-notifications');
  PERFORM cron.schedule('chat-expiry-reminders', '20 * * * *', 'SELECT public.remind_expiring_chats()');
  PERFORM cron.schedule('cleanup-notifications', '30 3 * * *', 'SELECT public.cleanup_notifications()');
END $$;

-- ---------- Realtime: the bell updates without reloading ----------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;
