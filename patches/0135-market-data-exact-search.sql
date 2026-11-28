-- 0135 — Market data search: exact, not approximate.
--
-- The live table carried an ivfflat index built on the EMPTY table (an
-- earlier draft). ivfflat learns its lists from the rows present when it is
-- built, so with 12,701 points (patches/0133) it found almost nothing — and
-- any approximate index drops matches when the search also filters by date,
-- state and category (it hands back a fixed number of nearest rows first,
-- then the filters thin them). At this size an exact scan is fast and
-- always complete. Revisit (HNSW + pgvector iterative scan) when the
-- warehouse reaches the hundreds of thousands.

DROP INDEX IF EXISTS public.market_data_embedding_idx;
DROP INDEX IF EXISTS public.idx_market_data_embedding;
