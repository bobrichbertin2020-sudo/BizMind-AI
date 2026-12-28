-- Fix: signed-in users could never read approved knowledge chunks.
-- Run order: 20 (replaces the policy from 010). Safe to re-run.
--
-- The old policy checked research_documents inside a subquery, but users have
-- no read access to research_documents (staff only), so the subquery always
-- returned nothing. A SECURITY DEFINER helper answers just "is this document
-- approved and not quarantined?" without exposing the documents table.

CREATE OR REPLACE FUNCTION public.is_document_published(p_document_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.research_documents d
     WHERE d.id = p_document_id AND d.is_approved AND NOT d.is_quarantined
  );
$$;

REVOKE ALL ON FUNCTION public.is_document_published(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_document_published(UUID) TO authenticated;

DROP POLICY IF EXISTS "knowledge_chunks_approved_read" ON public.knowledge_chunks;
CREATE POLICY "knowledge_chunks_approved_read" ON public.knowledge_chunks
  FOR SELECT TO authenticated USING (public.is_document_published(document_id));

-- match_knowledge_chunks joins research_documents / research_sources for the
-- title and source name; run that lookup with definer rights but keep the
-- approval check explicit so only published chunks are ever returned.
CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
  p_embedding       TEXT,
  p_embedding_model TEXT,
  p_match_count     INTEGER DEFAULT 4,
  p_min_similarity  DOUBLE PRECISION DEFAULT 0.55
)
RETURNS TABLE (id UUID, document_id UUID, content TEXT, similarity DOUBLE PRECISION, title TEXT, url TEXT, source_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.id, k.document_id, k.content,
         1 - (k.embedding <=> p_embedding::vector) AS similarity,
         d.title, d.url, s.name
    FROM public.knowledge_chunks k
    JOIN public.research_documents d ON d.id = k.document_id AND d.is_approved AND NOT d.is_quarantined
    LEFT JOIN public.research_sources s ON s.id = d.source_id
   WHERE auth.uid() IS NOT NULL
     AND k.embedding IS NOT NULL
     AND k.metadata->>'embedding_model' = p_embedding_model
     AND 1 - (k.embedding <=> p_embedding::vector) >= p_min_similarity
   ORDER BY k.embedding <=> p_embedding::vector
   LIMIT LEAST(GREATEST(p_match_count, 1), 10);
$$;

REVOKE ALL ON FUNCTION public.match_knowledge_chunks(TEXT, TEXT, INTEGER, DOUBLE PRECISION) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_knowledge_chunks(TEXT, TEXT, INTEGER, DOUBLE PRECISION) TO authenticated;
