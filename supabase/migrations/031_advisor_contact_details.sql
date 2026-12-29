-- ============================================================
-- 031: Advisor prompt v3 = v2 + who made BizMind and how to reach support,
-- so the AI answers "who created you?" / "how do I contact you?" correctly.
-- Prompt versions are immutable: v3 is a new row built from v2. Safe to re-run.
-- ============================================================

INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT 'BizMind advisor v3 (contact details)', 'advisor_system',
       replace(v2.content,
         'Be honest about uncertainty.',
         $add$About BizMind (only when the user asks who made it, or needs help with the app or their account):
- BizMind AI was created by BERTIN H, in Rwanda.
- Support: WhatsApp or phone +250 790 240 654, email bertintype@gmail.com, Instagram @_bertin.__ (https://www.instagram.com/_bertin.__/). All contact options are on the Contact page (/contact).

Be honest about uncertainty.$add$),
       v2.variables, false, NULL
  FROM public.ai_prompt_versions v2
 WHERE v2.name = 'BizMind advisor v2 (languages)'
   AND NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions WHERE name = 'BizMind advisor v3 (contact details)');

-- Activate v3 once (only if it was just added)
DO $$
DECLARE v_new UUID;
BEGIN
  SELECT id INTO v_new FROM public.ai_prompt_versions
   WHERE name = 'BizMind advisor v3 (contact details)' AND activated_at IS NULL;
  IF v_new IS NOT NULL THEN
    UPDATE public.ai_prompt_versions SET is_active = false
     WHERE prompt_type = 'advisor_system' AND is_active AND id <> v_new;
    UPDATE public.ai_prompt_versions SET is_active = true, activated_at = now() WHERE id = v_new;
  END IF;
END $$;
