-- 0303 — search indexes for names, phones and ticket numbers (Eddy,
-- 2026-12-17: "the pawn list screen is slow looking up pawns").
--
-- A search for "maria" on the pawn list read every customer of the store
-- (10,577 at Eddy's Jewelers) through the staff sign-in's row checks: ~0.4 s
-- for one word, every search. `ilike '%word%'` and the phone pattern
-- (`phone ~ '8[^0-9]*1[^0-9]*3…'`) can use a trigram index, so only the
-- customers that match are read and checked. The same filters are used by
-- the customer picker, the customer list and the header search
-- (customerSearchFilters), so they all get faster.
--
-- Indexes only: no data, no policy, no function changes (rule 1).
-- Rollback: DROP INDEX the four below.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_customers_first_name_trgm ON public.customers USING gin (first_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_last_name_trgm  ON public.customers USING gin (last_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_phone_trgm      ON public.customers USING gin (phone gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_loans_ticket_number_trgm  ON public.loans USING gin (ticket_number gin_trgm_ops);

ANALYZE public.customers;
ANALYZE public.loans;
