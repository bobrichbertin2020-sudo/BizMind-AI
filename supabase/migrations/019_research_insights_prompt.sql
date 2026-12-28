-- Versioned prompt for the research worker's "extract_insights" job.
-- Run order: 19. Safe to re-run.

INSERT INTO public.ai_prompt_versions (name, prompt_type, content, variables, is_active, activated_at)
SELECT 'Research insights v1', 'research_insights', $p$Extract up to 3 short, factual market insights useful to small businesses in Rwanda from this document.
Only use facts stated in the document (prices, demand, regulations, trends). Keep each insight to 1-3 sentences and include numbers when the document gives them.
Return ONLY a JSON object:
{"insights": [{"title": string, "content": string, "insight_type": "price" | "demand" | "regulation" | "trend" | "other", "confidence": number between 0 and 1}]}
Return {"insights": []} if the document has nothing useful.

SOURCE: {{source}}
DOCUMENT:
{{document}}$p$, '["source", "document"]'::jsonb, true, now()
 WHERE NOT EXISTS (SELECT 1 FROM public.ai_prompt_versions WHERE prompt_type = 'research_insights');
