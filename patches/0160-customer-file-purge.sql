-- 0160 — Remove a deleted customer's ID files once nothing needs them
-- (Eddy, 2026-12-01; CLAUDE.md rule 13).
--
-- A deleted customer's ID scans, signature and photos sit in the private
-- customer-documents bucket under <tenant>/<customer>/. The nightly job
-- (/api/cron/purge-customer-files) removes them once the customer has been
-- deleted for PURGE_GRACE_DAYS AND the record-retention years after their
-- last pawn / buy have passed (src/lib/compliance/file-purge.ts). A merged
-- customer is never purged: the customer they were merged into may still
-- point at those files.
--
-- OFF by default: until a shop turns settings.purge_deleted_customer_files
-- on, the job only reports what it would remove (Settings > Compliance).
-- Rows are never deleted — the customer and document rows stay, stamped.
-- No RLS policy is touched.

ALTER TABLE settings
  ADD COLUMN IF NOT EXISTS purge_deleted_customer_files BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN settings.purge_deleted_customer_files IS
  'On = the nightly job removes deleted customers'' ID files once retention ends (0160).';

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS files_purged_at TIMESTAMPTZ;
COMMENT ON COLUMN customers.files_purged_at IS
  'When the nightly job removed this deleted customer''s files from storage (0160).';

ALTER TABLE customer_documents
  ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
COMMENT ON COLUMN customer_documents.purged_at IS
  'The file at storage_path was removed by the purge job (0160); the row stays.';
