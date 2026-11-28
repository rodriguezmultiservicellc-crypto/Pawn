-- 0134 — Write a batch of market-data embeddings in ONE call.
--
-- The embed job wrote each vector with its own PATCH (one HTTP round trip
-- per row): 12,701 backfilled points (patches/0133) would take days at 50
-- per 15-minute run. This takes the ids and their vectors (as pgvector text
-- literals) together. Service role only — the job runs with it; no RLS
-- policy is touched. A row that already has a vector is left alone.

CREATE OR REPLACE FUNCTION public.market_data_set_embeddings(p_ids UUID[], p_vectors TEXT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF array_length(p_ids, 1) IS DISTINCT FROM array_length(p_vectors, 1) THEN
    RAISE EXCEPTION 'market_data_set_embeddings: % ids but % vectors',
      array_length(p_ids, 1), array_length(p_vectors, 1);
  END IF;
  UPDATE public.market_data_points m
     SET item_embedding = v.vec::vector(1536)
    FROM unnest(p_ids, p_vectors) AS v(id, vec)
   WHERE m.id = v.id
     AND m.item_embedding IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.market_data_set_embeddings(UUID[], TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_data_set_embeddings(UUID[], TEXT[]) TO service_role;
