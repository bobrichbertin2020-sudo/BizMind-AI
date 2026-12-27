-- Auto-delete unsaved chats after 48 hours of inactivity, to save storage.
-- Run order: 15 (depends on 006, 011)
--
-- A chat (ai_conversations + its ai_messages, via ON DELETE CASCADE) is deleted when
-- ALL of these are true:
--   * no message for 48 hours (updated_at is bumped on every new message), and
--   * it was not saved as an idea (no business_ideas row points to it), and
--   * it is not about a saved idea (ai_conversations.idea_id IS NULL), and
--   * it is not about one of the user's businesses (business_id IS NULL).
-- Saved ideas (business_ideas) are never deleted by this job.
--
-- Runs hourly via pg_cron, so a chat goes 48–49 hours after its last message.
-- Safe to re-run.

CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE INDEX IF NOT EXISTS idx_ideas_conversation ON public.business_ideas(conversation_id);

CREATE OR REPLACE FUNCTION public.purge_unsaved_conversations(p_older_than INTERVAL DEFAULT INTERVAL '48 hours')
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_deleted INTEGER;
BEGIN
  DELETE FROM public.ai_conversations c
   WHERE c.updated_at < now() - p_older_than
     AND c.idea_id IS NULL
     AND c.business_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.business_ideas i WHERE i.conversation_id = c.id);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION public.purge_unsaved_conversations(INTERVAL) IS
  'Deletes chats not saved as an idea and not linked to an idea or business, after 48h without messages. Run hourly by pg_cron.';

-- Only the scheduler (database owner) may run it; app users cannot call it.
REVOKE ALL ON FUNCTION public.purge_unsaved_conversations(INTERVAL) FROM PUBLIC, anon, authenticated;

-- (Re)schedule hourly at minute 15
DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'purge-unsaved-chats';
  PERFORM cron.schedule('purge-unsaved-chats', '15 * * * *', 'SELECT public.purge_unsaved_conversations()');
END $$;
