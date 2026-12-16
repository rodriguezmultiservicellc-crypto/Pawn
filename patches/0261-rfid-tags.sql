-- ============================================================================
-- 0261 — RFID tags, phase R1 (Eddy, 2026-12-16; design
-- docs/superpowers/specs/2026-12-11-rfid-inventory-control-design.md, plan
-- docs/superpowers/plans/2026-12-16-rfid-r1-r4.md — the plan's decisions win).
--
-- A tag is an ALIAS for a code the app already understands. rfid_tags maps a
-- chip's TAG ID (column `epc`: a UHF EPC or an NFC UID — upper-case hex, 8–64
-- characters; R0: Eddy's reader is an ACS ACR122U, NFC) to ONE inventory
-- piece or ONE pledged item. Every scan path asks the same resolver, so a
-- piece read once by barcode and once by its tag is ONE read.
--
-- The TAG TABLE IS ASKED FIRST for any 8–64 hex code: a linked tag wins,
-- otherwise today's parsing. rfid_link_tag refuses a tag ID that is already a
-- SKU, inventory number, legacy code or ticket number of the store, so a
-- short all-digit UID can never shadow a piece's own code.
--
-- 1. rfid_tags. UNIQUE (tenant, epc): a tag ID has one row per store, ever —
--    re-linking a removed tag re-points that row (the history is in
--    audit_log). At most ONE active tag per piece. RLS ON with NO policy
--    (decision 6): read through the service role after the permission check.
-- 2. settings.rfid_enabled (off by default; the owner turns it on). Copied by
--    tenant_copy_setup (a setting, not a login).
-- 3. rfid_link_tag / rfid_retire_tag / rfid_resolve — SECURITY DEFINER,
--    service_role only (rule 53). The app guards with
--    requirePermission('inventory.rfid_tags') first.
-- 4. count_add_reads REPLACED (0075's body + tags): a linked tag is stored
--    under the piece's canonical code (SKU, or the ticket-item code), so
--    UNIQUE (session_id, code) keeps a barcode read and a tag read of one
--    piece as one row. A retired / lost tag is stored as read
--    (count_reads.tag_status) and is 'unexpected' with reason 'retired_tag';
--    a hex code nobody knows (not a tag, not a SKU, and not an inventory
--    number of 12 digits or fewer) is 'unknown_tag'. count_findings REPLACED
--    for those two reasons. A transfer check finds the SENDING store's tags
--    of the pieces on the transfer.
-- 5. Lifecycle triggers (row-level, they only touch rfid_tags; a piece with
--    no tag row never enters the exception block):
--      piece sold / scrapped / soft-deleted → its active tag retired
--      piece back in stock (return restock, layaway reopen, restore) →
--        its latest tag re-activated when it was retired automatically
--      piece moved to another store (transfer accept) → its tags move along
--      forfeiture (inventory row with source_collateral_item_id) → the
--        collateral's active tag RE-POINTED to the new piece
--      loan redeemed / voided → its collateral tags retired; reopened (a
--        payment void) → re-activated; collateral soft-deleted → retired
-- 6. rfid_tagged(inventory_items): computed field for the inventory list's
--    RFID mark and "Needs RFID tag" filter. SECURITY DEFINER, checks the
--    caller is staff of the row's store inside (rule 53's exception).
--
-- Rollback
--   DROP FUNCTION rfid_tagged(inventory_items);
--   DROP TRIGGER trg_rfid_inventory_lifecycle ON inventory_items;
--   DROP TRIGGER trg_rfid_forfeit_repoint ON inventory_items;
--   DROP TRIGGER trg_rfid_loan_lifecycle ON loans;
--   DROP TRIGGER trg_rfid_collateral_deleted ON loan_collateral_items;
--   DROP FUNCTION rfid_* ; re-run 0075's count_add_reads / count_findings and
--   0251's tenant_copy_setup; ALTER TABLE count_reads DROP COLUMN tag_status;
--   ALTER TABLE settings DROP COLUMN rfid_enabled; DROP TABLE rfid_tags.
-- ============================================================================

-- ── 1. rfid_tags ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.rfid_tags (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  epc                TEXT NOT NULL CONSTRAINT rfid_tags_epc_shape CHECK (epc ~ '^[0-9A-F]{8,64}$'),
  inventory_item_id  UUID REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  collateral_item_id UUID REFERENCES public.loan_collateral_items(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'active'
                       CONSTRAINT rfid_tags_status CHECK (status IN ('active', 'retired', 'lost')),
  origin             TEXT NOT NULL DEFAULT 'linked'
                       CONSTRAINT rfid_tags_origin CHECK (origin IN ('linked', 'encoded')),
  linked_by          UUID REFERENCES auth.users(id),
  linked_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retired_by         UUID REFERENCES auth.users(id),
  retired_at         TIMESTAMPTZ,
  retire_reason      TEXT CONSTRAINT rfid_tags_retire_reason CHECK (retire_reason IN (
                       'sold', 'scrapped', 'redeemed', 'voided', 'deleted', 'replaced', 'manual')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT rfid_tags_one_target CHECK ((inventory_item_id IS NULL) <> (collateral_item_id IS NULL)),
  CONSTRAINT rfid_tags_retired_pair CHECK ((status = 'active') = (retired_at IS NULL)),
  CONSTRAINT rfid_tags_reason_pair CHECK ((status = 'retired') = (retire_reason IS NOT NULL)),
  CONSTRAINT rfid_tags_tenant_epc UNIQUE (tenant_id, epc)
);

CREATE UNIQUE INDEX IF NOT EXISTS rfid_tags_one_active_piece
  ON public.rfid_tags (inventory_item_id) WHERE status = 'active' AND inventory_item_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS rfid_tags_one_active_collateral
  ON public.rfid_tags (collateral_item_id) WHERE status = 'active' AND collateral_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rfid_tags_piece ON public.rfid_tags (inventory_item_id) WHERE inventory_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rfid_tags_collateral ON public.rfid_tags (collateral_item_id) WHERE collateral_item_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rfid_tags_epc ON public.rfid_tags (epc);

DROP TRIGGER IF EXISTS trg_rfid_tags_updated_at ON public.rfid_tags;
CREATE TRIGGER trg_rfid_tags_updated_at BEFORE UPDATE ON public.rfid_tags
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.rfid_tags ENABLE ROW LEVEL SECURITY;
-- NO policy (decision 6): service role after the permission check.

COMMENT ON TABLE public.rfid_tags IS
  'RFID tag = alias of a piece or a pledged item (patches/0261). Written only by rfid_* functions and the lifecycle triggers. RLS on, no policy.';
COMMENT ON COLUMN public.rfid_tags.epc IS
  'The tag ID the reader gives: a UHF EPC or an NFC UID, upper-case hex, 8-64 characters. Opaque: nothing else is ever written to a chip.';

-- ── 2. settings.rfid_enabled + count_reads.tag_status ────────────────────────
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS rfid_enabled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.count_reads
  ADD COLUMN IF NOT EXISTS tag_status TEXT
    CONSTRAINT count_reads_tag_status CHECK (tag_status IN ('active', 'retired', 'lost', 'unknown'));

-- ── 3. Functions ────────────────────────────────────────────────────────────

-- The code a piece's barcode carries: its SKU, or the ticket-item code that
-- count_start writes for a pledged item (ticket_number || '-' || position+1).
CREATE OR REPLACE FUNCTION public.rfid_canonical_code(p_inventory_item_id UUID, p_collateral_item_id UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (SELECT i.sku FROM inventory_items i WHERE i.id = p_inventory_item_id),
    (SELECT l.ticket_number || '-' || (c.position + 1)
       FROM loan_collateral_items c JOIN loans l ON l.id = c.loan_id
      WHERE c.id = p_collateral_item_id)
  );
$$;

-- Link a tag to ONE piece or pledged item. Returns the tag's id.
--   rfid_off                the store has RFID off
--   rfid_bad_epc            not 8–64 hex characters
--   rfid_tag_is_a_code      the tag ID is already a SKU / number / ticket of the store
--   rfid_bad_target         not exactly one of piece / pledged item
--   rfid_item_not_found     not this store's, or deleted
--   rfid_item_not_in_stock  the piece is sold or scrapped
--   rfid_loan_closed        the pledged item's ticket is not open
--   rfid_tag_in_use:<code>  the tag is active on another piece
-- The piece's previous active tag is retired as 'replaced'. A removed tag
-- read again is re-pointed (one row per tag ID per store).
CREATE OR REPLACE FUNCTION public.rfid_link_tag(
  p_tenant_id          UUID,
  p_user_id            UUID,
  p_epc                TEXT,
  p_inventory_item_id  UUID DEFAULT NULL,
  p_collateral_item_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_epc     TEXT := upper(btrim(regexp_replace(COALESCE(p_epc, ''), '[\r\n\t ]', '', 'g')));
  v_row     rfid_tags%ROWTYPE;
  v_status  TEXT;
  v_deleted TIMESTAMPTZ;
  v_id      UUID;
BEGIN
  PERFORM 1 FROM settings WHERE tenant_id = p_tenant_id AND rfid_enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'rfid_off' USING ERRCODE = 'P0001'; END IF;
  IF v_epc !~ '^[0-9A-F]{8,64}$' THEN RAISE EXCEPTION 'rfid_bad_epc' USING ERRCODE = 'P0001'; END IF;

  -- A tag ID must never read as one of the store's own codes.
  IF EXISTS (SELECT 1 FROM inventory_items i
              WHERE i.tenant_id = p_tenant_id AND i.deleted_at IS NULL
                AND (upper(i.sku) = v_epc
                     OR upper(COALESCE(i.legacy_code, '')) = v_epc
                     OR (v_epc ~ '^\d{1,12}$' AND i.sku_number = v_epc::bigint)))
     OR EXISTS (SELECT 1 FROM loans l WHERE l.tenant_id = p_tenant_id AND upper(l.ticket_number) = v_epc)
     OR EXISTS (SELECT 1 FROM repair_tickets r WHERE r.tenant_id = p_tenant_id AND upper(r.ticket_number) = v_epc) THEN
    RAISE EXCEPTION 'rfid_tag_is_a_code' USING ERRCODE = 'P0001';
  END IF;

  IF (p_inventory_item_id IS NULL) = (p_collateral_item_id IS NULL) THEN
    RAISE EXCEPTION 'rfid_bad_target' USING ERRCODE = 'P0001';
  END IF;

  IF p_inventory_item_id IS NOT NULL THEN
    SELECT i.status::text, i.deleted_at INTO v_status, v_deleted
      FROM inventory_items i WHERE i.id = p_inventory_item_id AND i.tenant_id = p_tenant_id;
    IF NOT FOUND OR v_deleted IS NOT NULL THEN RAISE EXCEPTION 'rfid_item_not_found' USING ERRCODE = 'P0002'; END IF;
    IF v_status IN ('sold', 'scrapped') THEN RAISE EXCEPTION 'rfid_item_not_in_stock' USING ERRCODE = 'P0001'; END IF;
  ELSE
    SELECT l.status::text INTO v_status
      FROM loan_collateral_items c JOIN loans l ON l.id = c.loan_id
     WHERE c.id = p_collateral_item_id AND c.tenant_id = p_tenant_id AND l.tenant_id = p_tenant_id
       AND c.deleted_at IS NULL AND l.deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'rfid_item_not_found' USING ERRCODE = 'P0002'; END IF;
    PERFORM 1 FROM tenants WHERE id = p_tenant_id AND has_pawn;
    IF NOT FOUND THEN RAISE EXCEPTION 'rfid_item_not_found' USING ERRCODE = 'P0002'; END IF;
    IF v_status NOT IN ('active', 'extended', 'partial_paid') THEN
      RAISE EXCEPTION 'rfid_loan_closed' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT * INTO v_row FROM rfid_tags WHERE tenant_id = p_tenant_id AND epc = v_epc FOR UPDATE;
  IF FOUND AND v_row.status = 'active' THEN
    IF v_row.inventory_item_id IS NOT DISTINCT FROM p_inventory_item_id
       AND v_row.collateral_item_id IS NOT DISTINCT FROM p_collateral_item_id THEN
      RETURN v_row.id; -- already this piece's tag
    END IF;
    RAISE EXCEPTION 'rfid_tag_in_use:%',
      COALESCE(rfid_canonical_code(v_row.inventory_item_id, v_row.collateral_item_id), '?')
      USING ERRCODE = 'P0001';
  END IF;

  -- The piece's previous tag steps aside.
  UPDATE rfid_tags
     SET status = 'retired', retired_at = NOW(), retired_by = p_user_id, retire_reason = 'replaced'
   WHERE tenant_id = p_tenant_id AND status = 'active'
     AND ((p_inventory_item_id IS NOT NULL AND inventory_item_id = p_inventory_item_id)
       OR (p_collateral_item_id IS NOT NULL AND collateral_item_id = p_collateral_item_id));

  IF v_row.id IS NOT NULL THEN
    UPDATE rfid_tags
       SET inventory_item_id = p_inventory_item_id, collateral_item_id = p_collateral_item_id,
           status = 'active', origin = 'linked', linked_by = p_user_id, linked_at = NOW(),
           retired_by = NULL, retired_at = NULL, retire_reason = NULL
     WHERE id = v_row.id
     RETURNING id INTO v_id;
  ELSE
    INSERT INTO rfid_tags (tenant_id, epc, inventory_item_id, collateral_item_id, origin, linked_by)
    VALUES (p_tenant_id, v_epc, p_inventory_item_id, p_collateral_item_id, 'linked', p_user_id)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END;
$$;

-- Take a tag off its piece (Remove), once.
CREATE OR REPLACE FUNCTION public.rfid_retire_tag(
  p_tenant_id UUID,
  p_user_id   UUID,
  p_tag_id    UUID,
  p_reason    TEXT DEFAULT 'manual'
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('sold', 'scrapped', 'redeemed', 'voided', 'deleted', 'replaced', 'manual') THEN
    RAISE EXCEPTION 'rfid_bad_reason' USING ERRCODE = 'P0001';
  END IF;
  UPDATE rfid_tags
     SET status = 'retired', retired_at = NOW(), retired_by = p_user_id, retire_reason = p_reason
   WHERE id = p_tag_id AND tenant_id = p_tenant_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'rfid_tag_not_active' USING ERRCODE = 'P0001'; END IF;
END;
$$;

-- What each code is as a tag. One row per distinct, non-empty input code.
--   o_status  active | retired | lost | unknown (no tag with that ID here)
--   o_code    the piece's canonical code (SKU / ticket-item code)
CREATE OR REPLACE FUNCTION public.rfid_resolve(p_tenant_id UUID, p_codes TEXT[])
RETURNS TABLE (
  o_input              TEXT,
  o_epc                TEXT,
  o_tag_id             UUID,
  o_status             TEXT,
  o_retire_reason      TEXT,
  o_inventory_item_id  UUID,
  o_collateral_item_id UUID,
  o_loan_id            UUID,
  o_code               TEXT
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH input AS (
    SELECT DISTINCT x AS raw, upper(btrim(regexp_replace(x, '[\r\n\t ]', '', 'g'))) AS epc
      FROM unnest(COALESCE(p_codes, ARRAY[]::text[])) AS x
     WHERE x IS NOT NULL AND btrim(x) <> ''
     LIMIT 500
  )
  SELECT n.raw, n.epc, t.id,
         COALESCE(t.status, 'unknown'),
         t.retire_reason,
         t.inventory_item_id, t.collateral_item_id, c.loan_id,
         CASE WHEN t.id IS NOT NULL THEN rfid_canonical_code(t.inventory_item_id, t.collateral_item_id) END
    FROM input n
    LEFT JOIN rfid_tags t ON t.tenant_id = p_tenant_id AND t.epc = n.epc
    LEFT JOIN loan_collateral_items c ON c.id = t.collateral_item_id;
$$;

-- ── 4. count_add_reads + count_findings (0075's bodies + tags) ──────────────
CREATE OR REPLACE FUNCTION count_add_reads(
  p_tenant_id  UUID,
  p_session_id UUID,
  p_user_id    UUID,
  p_codes      TEXT[],
  p_source     TEXT DEFAULT 'scanner'
)
RETURNS TABLE (o_code TEXT, o_outcome TEXT, o_description TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session   count_sessions%ROWTYPE;
  v_code      TEXT;
  v_sku       TEXT;
  v_num       BIGINT;
  v_ticket    TEXT;
  v_pos       INTEGER;
  v_expected  UUID;
  v_inv       UUID;
  v_coll      UUID;
  v_desc      TEXT;
  v_inserted  BOOLEAN;
  v_dup       BOOLEAN;
  v_tag       rfid_tags%ROWTYPE;
  v_tag_state TEXT;
BEGIN
  SELECT * INTO v_session FROM count_sessions
   WHERE id = p_session_id AND tenant_id = p_tenant_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'count_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_session.status <> 'open' THEN
    RAISE EXCEPTION 'count_not_open' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(array_length(p_codes, 1), 0) > 500 THEN
    RAISE EXCEPTION 'count_batch_too_large' USING ERRCODE = 'P0001';
  END IF;

  FOR v_code IN
    SELECT DISTINCT upper(btrim(regexp_replace(x, '[\r\n\t]', '', 'g')))
      FROM unnest(p_codes) AS x
     WHERE x IS NOT NULL
  LOOP
    CONTINUE WHEN v_code = '' OR length(v_code) > 64;
    v_expected := NULL; v_inv := NULL; v_coll := NULL; v_desc := NULL;
    v_sku := NULL; v_num := NULL; v_ticket := NULL; v_pos := NULL;
    v_tag := NULL; v_tag_state := NULL;

    -- A tag? Asked first for any hex code. This store's own, or — on a
    -- transfer check — the sending store's tag of a piece on the transfer.
    IF v_code ~ '^[0-9A-F]{8,64}$' THEN
      SELECT t.* INTO v_tag
        FROM rfid_tags t
       WHERE t.epc = v_code
         AND (t.tenant_id = p_tenant_id
              OR (v_session.kind = 'transfer' AND t.inventory_item_id IN (
                    SELECT e.inventory_item_id FROM count_expected e
                     WHERE e.session_id = p_session_id AND e.inventory_item_id IS NOT NULL)))
       ORDER BY (t.status = 'active') DESC, (t.tenant_id = p_tenant_id) DESC
       LIMIT 1;
    END IF;

    IF v_tag.id IS NOT NULL AND v_tag.status = 'active' THEN
      -- Stored under the piece's own code: a barcode read of it is the same row.
      v_tag_state := 'active';
      v_inv := v_tag.inventory_item_id;
      v_coll := v_tag.collateral_item_id;
      v_code := COALESCE(upper(rfid_canonical_code(v_inv, v_coll)), v_code);
      SELECT e.id, e.description INTO v_expected, v_desc
        FROM count_expected e
       WHERE e.session_id = p_session_id
         AND ((v_inv IS NOT NULL AND e.inventory_item_id = v_inv)
           OR (v_coll IS NOT NULL AND e.collateral_item_id = v_coll))
       LIMIT 1;
      IF v_expected IS NULL THEN
        SELECT COALESCE(i.description, c.description) INTO v_desc
          FROM (SELECT 1) one
          LEFT JOIN inventory_items i ON i.id = v_inv
          LEFT JOIN loan_collateral_items c ON c.id = v_coll;
      END IF;
    ELSIF v_tag.id IS NOT NULL THEN
      -- Retired or lost: kept as read, never counted as the piece.
      v_tag_state := v_tag.status;
      v_inv := v_tag.inventory_item_id;
      v_coll := v_tag.collateral_item_id;
      SELECT COALESCE(i.description, c.description) INTO v_desc
        FROM (SELECT 1) one
        LEFT JOIN inventory_items i ON i.id = v_inv
        LEFT JOIN loan_collateral_items c ON c.id = v_coll;
    ELSIF v_code ~ '^PT-\d+-\d{1,3}$' THEN
      v_ticket := substring(v_code FROM '^(PT-\d+)-\d{1,3}$');
      v_pos := substring(v_code FROM '^PT-\d+-(\d{1,3})$')::int - 1;
      SELECT e.id, e.collateral_item_id, e.description INTO v_expected, v_coll, v_desc
        FROM count_expected e
       WHERE e.session_id = p_session_id AND upper(e.code) = v_code
       LIMIT 1;
      IF v_expected IS NULL THEN
        SELECT c.id, c.description INTO v_coll, v_desc
          FROM loans l
          JOIN loan_collateral_items c ON c.loan_id = l.id AND c.deleted_at IS NULL
         WHERE l.tenant_id = p_tenant_id
           AND l.ticket_number = v_ticket
           AND l.deleted_at IS NULL
           AND c.position = v_pos
         LIMIT 1;
      END IF;
    ELSIF v_code !~ '^RT-\d+$' THEN
      IF v_code ~ '^INV-\d{1,12}$' THEN
        v_sku := v_code;
        v_num := substring(v_code FROM 5)::bigint;
      ELSIF v_code ~ '^\d{1,12}$' THEN
        v_num := NULLIF(v_code::bigint, 0);
        v_sku := 'INV-' || CASE WHEN length(v_code::bigint::text) >= 6
                                THEN v_code::bigint::text
                                ELSE lpad(v_code::bigint::text, 6, '0') END;
      ELSE
        v_sku := v_code;
      END IF;

      SELECT e.id, e.inventory_item_id, e.description INTO v_expected, v_inv, v_desc
        FROM count_expected e
       WHERE e.session_id = p_session_id
         AND e.inventory_item_id IS NOT NULL
         AND (upper(e.code) = v_sku OR (v_num IS NOT NULL AND e.sku_number = v_num))
       ORDER BY (upper(e.code) = v_sku) DESC
       LIMIT 1;

      IF v_expected IS NULL THEN
        SELECT i.id, i.description INTO v_inv, v_desc
          FROM inventory_items i
         WHERE i.tenant_id = p_tenant_id AND i.deleted_at IS NULL AND i.sku = v_sku
         LIMIT 1;
        IF v_inv IS NULL THEN
          SELECT i.id, i.description INTO v_inv, v_desc
            FROM inventory_items i
           WHERE i.tenant_id = p_tenant_id AND i.deleted_at IS NULL AND upper(i.sku) = v_sku
           LIMIT 1;
        END IF;
        IF v_inv IS NULL AND v_num IS NOT NULL THEN
          SELECT i.id, i.description INTO v_inv, v_desc
            FROM inventory_items i
           WHERE i.tenant_id = p_tenant_id AND i.deleted_at IS NULL AND i.sku_number = v_num
           LIMIT 1;
        END IF;
      END IF;
      -- A hex code that is neither a tag nor a SKU here. An inventory number
      -- of 12 digits or fewer stays 'unknown_code'.
      IF v_inv IS NULL AND v_code ~ '^[0-9A-F]{8,64}$' AND v_code !~ '^\d{1,12}$' THEN
        v_tag_state := 'unknown';
      END IF;
    END IF;

    -- Another code for the same piece already read (INV-000123 vs 000123,
    -- or its tag vs its barcode)? A retired tag never counts as the piece.
    v_dup := COALESCE(v_tag_state, 'active') = 'active' AND (
      (v_expected IS NOT NULL AND EXISTS (
        SELECT 1 FROM count_reads r
         WHERE r.session_id = p_session_id AND r.expected_id = v_expected AND r.code <> v_code))
      OR (v_expected IS NULL AND (v_inv IS NOT NULL OR v_coll IS NOT NULL) AND EXISTS (
        SELECT 1 FROM count_reads r
         WHERE r.session_id = p_session_id AND r.code <> v_code
           AND COALESCE(r.tag_status, 'active') = 'active'
           AND ((v_inv IS NOT NULL AND r.inventory_item_id = v_inv)
             OR (v_coll IS NOT NULL AND r.collateral_item_id = v_coll)))));

    INSERT INTO count_reads AS r (
      tenant_id, session_id, code, expected_id, inventory_item_id, collateral_item_id,
      source, first_read_by, tag_status
    ) VALUES (
      p_tenant_id, p_session_id, v_code, v_expected, v_inv, v_coll,
      CASE WHEN p_source IN ('scanner', 'rfid', 'manual') THEN p_source ELSE 'scanner' END,
      p_user_id, v_tag_state
    )
    ON CONFLICT (session_id, code) DO UPDATE
      SET read_count = r.read_count + 1, last_seen_at = NOW()
    RETURNING (r.xmax = 0) INTO v_inserted;

    o_code := v_code;
    o_description := v_desc;
    o_outcome := CASE
      WHEN NOT v_inserted OR v_dup THEN 'repeat'
      WHEN v_tag_state IN ('retired', 'lost') THEN 'unexpected'
      WHEN v_expected IS NOT NULL THEN 'expected'
      WHEN v_inv IS NOT NULL OR v_coll IS NOT NULL THEN 'unexpected'
      ELSE 'unknown'
    END;
    RETURN NEXT;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION count_findings(p_session_id UUID)
RETURNS TABLE (
  o_kind               TEXT,
  o_reason             TEXT,
  o_code               TEXT,
  o_inventory_item_id  UUID,
  o_collateral_item_id UUID,
  o_loan_id            UUID,
  o_description        TEXT,
  o_value              NUMERIC
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH s AS (
    SELECT * FROM count_sessions WHERE id = p_session_id
  ),
  seen AS (
    SELECT DISTINCT expected_id FROM count_reads
     WHERE session_id = p_session_id AND expected_id IS NOT NULL
  ),
  not_seen AS (
    SELECT
      e.*,
      s.kind AS s_kind,
      CASE
        WHEN s.kind = 'vault' THEN
          CASE WHEN l.id IS NULL OR l.deleted_at IS NOT NULL OR c.deleted_at IS NOT NULL
                    OR l.status NOT IN ('active', 'extended', 'partial_paid')
               THEN COALESCE(l.status::text, 'deleted') END
        WHEN s.kind = 'case' THEN
          CASE WHEN i.id IS NULL OR i.deleted_at IS NOT NULL THEN 'deleted'
               WHEN i.tenant_id <> s.tenant_id THEN 'transferred'
               WHEN i.status <> 'available' THEN i.status::text
               WHEN i.location <> s.scope_location THEN 'moved'
          END
      END AS left_reason
    FROM count_expected e
    CROSS JOIN s
    LEFT JOIN inventory_items i       ON i.id = e.inventory_item_id
    LEFT JOIN loan_collateral_items c ON c.id = e.collateral_item_id
    LEFT JOIN loans l                 ON l.id = c.loan_id
    WHERE e.session_id = p_session_id
      AND e.id NOT IN (SELECT expected_id FROM seen)
  ),
  stray AS (
    SELECT DISTINCT ON (COALESCE(r.inventory_item_id::text, r.collateral_item_id::text, 'code:' || r.code))
      r.code,
      r.inventory_item_id,
      r.collateral_item_id,
      c.loan_id,
      COALESCE(i.description, c.description) AS description,
      COALESCE(i.cost_basis, c.est_value, 0) AS value,
      CASE
        WHEN r.tag_status IN ('retired', 'lost') THEN 'unexpected'
        WHEN r.inventory_item_id IS NOT NULL
             AND s.kind = 'case' AND i.status = 'held'
             AND s.scope_location IN ('case', 'display')
          THEN 'held_in_sales'
        ELSE 'unexpected'
      END AS kind,
      CASE
        WHEN r.tag_status IN ('retired', 'lost') THEN 'retired_tag'
        WHEN r.tag_status = 'unknown' THEN 'unknown_tag'
        WHEN r.inventory_item_id IS NULL AND r.collateral_item_id IS NULL THEN 'unknown_code'
        WHEN r.inventory_item_id IS NOT NULL THEN
          CASE
            WHEN s.kind = 'case' AND i.status = 'held' AND s.scope_location IN ('case', 'display') THEN NULL
            WHEN s.kind = 'transfer' THEN 'not_on_transfer'
            WHEN i.status NOT IN ('available', 'held') THEN 'not_in_stock'
            WHEN s.kind = 'vault' THEN 'not_in_scope'
            WHEN i.location <> s.scope_location THEN 'other_location'
            WHEN i.status = 'held' THEN 'other_status'
            WHEN (s.scope_shelf IS NOT NULL
                  AND lower(btrim(COALESCE(i.shelf_location, ''))) <> lower(s.scope_shelf))
              OR (s.scope_category IS NOT NULL AND i.category <> s.scope_category)
              THEN 'not_in_scope'
            ELSE 'added_after_start'
          END
        ELSE
          CASE
            WHEN l.deleted_at IS NOT NULL OR l.status IN ('redeemed', 'forfeited', 'voided') THEN 'loan_closed'
            WHEN s.kind = 'vault' THEN 'added_after_start'
            ELSE 'pledged_item'
          END
      END AS reason
    FROM count_reads r
    CROSS JOIN s
    LEFT JOIN inventory_items i       ON i.id = r.inventory_item_id
    LEFT JOIN loan_collateral_items c ON c.id = r.collateral_item_id
    LEFT JOIN loans l                 ON l.id = c.loan_id
    WHERE r.session_id = p_session_id
      AND r.expected_id IS NULL
    ORDER BY COALESCE(r.inventory_item_id::text, r.collateral_item_id::text, 'code:' || r.code), r.first_seen_at
  )
  SELECT
    CASE
      WHEN n.left_reason IS NOT NULL THEN 'left_during_count'
      WHEN n.collateral_item_id IS NOT NULL THEN 'missing_pledge'
      ELSE 'missing'
    END,
    n.left_reason,
    n.code, n.inventory_item_id, n.collateral_item_id, n.loan_id, n.description, n.value
  FROM not_seen n
  UNION ALL
  SELECT t.kind, t.reason, t.code, t.inventory_item_id, t.collateral_item_id, t.loan_id,
         t.description, t.value
  FROM stray t;
$$;

-- ── 5. Lifecycle triggers ───────────────────────────────────────────────────

-- A piece: sold / scrapped / deleted retires its tag; back in stock
-- re-activates the latest one if it was retired automatically; a move to
-- another store takes the tags along.
CREATE OR REPLACE FUNCTION public.rfid_inventory_lifecycle()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_was_live BOOLEAN := OLD.deleted_at IS NULL AND OLD.status::text NOT IN ('sold', 'scrapped');
  v_is_live  BOOLEAN := NEW.deleted_at IS NULL AND NEW.status::text NOT IN ('sold', 'scrapped');
  v_reason   TEXT;
  v_latest   rfid_tags%ROWTYPE;
BEGIN
  -- Most pieces have no tag: no work, no subtransaction.
  IF NOT EXISTS (SELECT 1 FROM rfid_tags WHERE inventory_item_id = NEW.id) THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      UPDATE rfid_tags t SET tenant_id = NEW.tenant_id
       WHERE t.inventory_item_id = NEW.id AND t.tenant_id = OLD.tenant_id
         AND NOT EXISTS (SELECT 1 FROM rfid_tags d WHERE d.tenant_id = NEW.tenant_id AND d.epc = t.epc);
    END IF;

    IF v_was_live AND NOT v_is_live THEN
      v_reason := CASE WHEN NEW.deleted_at IS NOT NULL THEN 'deleted'
                       WHEN NEW.status::text = 'sold' THEN 'sold'
                       ELSE 'scrapped' END;
      UPDATE rfid_tags
         SET status = 'retired', retired_at = NOW(), retired_by = NEW.updated_by, retire_reason = v_reason
       WHERE inventory_item_id = NEW.id AND status = 'active';
    ELSIF v_is_live AND NOT v_was_live THEN
      SELECT * INTO v_latest FROM rfid_tags
       WHERE inventory_item_id = NEW.id
       ORDER BY COALESCE(retired_at, linked_at) DESC, linked_at DESC
       LIMIT 1;
      IF v_latest.status = 'retired' AND v_latest.retire_reason IN ('sold', 'scrapped', 'deleted')
         AND v_latest.tenant_id = NEW.tenant_id
         AND NOT EXISTS (SELECT 1 FROM rfid_tags WHERE inventory_item_id = NEW.id AND status = 'active') THEN
        UPDATE rfid_tags
           SET status = 'active', retired_at = NULL, retired_by = NULL, retire_reason = NULL
         WHERE id = v_latest.id;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Tag bookkeeping never blocks a sale, a return or a delete.
    RAISE WARNING 'rfid_inventory_lifecycle %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_rfid_inventory_lifecycle ON public.inventory_items;
CREATE TRIGGER trg_rfid_inventory_lifecycle
AFTER UPDATE OF status, deleted_at, tenant_id ON public.inventory_items
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status
   OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at
   OR OLD.tenant_id IS DISTINCT FROM NEW.tenant_id)
EXECUTE FUNCTION public.rfid_inventory_lifecycle();

-- Forfeiture: the pledged item's tag now names the new piece. Nothing is retagged.
CREATE OR REPLACE FUNCTION public.rfid_forfeit_repoint()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rfid_tags WHERE collateral_item_id = NEW.source_collateral_item_id AND status = 'active') THEN
    RETURN NULL;
  END IF;
  BEGIN
    UPDATE rfid_tags
       SET inventory_item_id = NEW.id, collateral_item_id = NULL
     WHERE collateral_item_id = NEW.source_collateral_item_id
       AND tenant_id = NEW.tenant_id
       AND status = 'active'
       AND NOT EXISTS (SELECT 1 FROM rfid_tags x WHERE x.inventory_item_id = NEW.id AND x.status = 'active');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rfid_forfeit_repoint %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_rfid_forfeit_repoint ON public.inventory_items;
CREATE TRIGGER trg_rfid_forfeit_repoint
AFTER INSERT ON public.inventory_items
FOR EACH ROW
WHEN (NEW.source_collateral_item_id IS NOT NULL)
EXECUTE FUNCTION public.rfid_forfeit_repoint();

-- A ticket: redeemed / voided retires its collateral tags; reopened (a
-- payment void) re-activates them.
CREATE OR REPLACE FUNCTION public.rfid_loan_lifecycle()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_open_old BOOLEAN := OLD.status::text IN ('active', 'extended', 'partial_paid');
  v_open_new BOOLEAN := NEW.status::text IN ('active', 'extended', 'partial_paid');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM rfid_tags t JOIN loan_collateral_items c ON c.id = t.collateral_item_id
     WHERE c.loan_id = NEW.id
  ) THEN
    RETURN NULL;
  END IF;
  BEGIN
    IF v_open_old AND NEW.status::text IN ('redeemed', 'voided') THEN
      UPDATE rfid_tags t
         SET status = 'retired', retired_at = NOW(), retired_by = NEW.updated_by,
             retire_reason = CASE WHEN NEW.status::text = 'voided' THEN 'voided' ELSE 'redeemed' END
        FROM loan_collateral_items c
       WHERE c.id = t.collateral_item_id AND c.loan_id = NEW.id AND t.status = 'active';
    ELSIF OLD.status::text IN ('redeemed', 'voided') AND v_open_new THEN
      UPDATE rfid_tags t
         SET status = 'active', retired_at = NULL, retired_by = NULL, retire_reason = NULL
       WHERE t.id IN (
         SELECT DISTINCT ON (x.collateral_item_id) x.id
           FROM rfid_tags x JOIN loan_collateral_items c ON c.id = x.collateral_item_id
          WHERE c.loan_id = NEW.id AND c.deleted_at IS NULL
          ORDER BY x.collateral_item_id, COALESCE(x.retired_at, x.linked_at) DESC, x.linked_at DESC
       )
         AND t.status = 'retired' AND t.retire_reason IN ('redeemed', 'voided')
         AND NOT EXISTS (SELECT 1 FROM rfid_tags a
                          WHERE a.collateral_item_id = t.collateral_item_id AND a.status = 'active');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rfid_loan_lifecycle %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_rfid_loan_lifecycle ON public.loans;
CREATE TRIGGER trg_rfid_loan_lifecycle
AFTER UPDATE OF status ON public.loans
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.rfid_loan_lifecycle();

-- A pledged item taken off its ticket: its tag is retired.
CREATE OR REPLACE FUNCTION public.rfid_collateral_deleted()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM rfid_tags WHERE collateral_item_id = NEW.id AND status = 'active') THEN
    RETURN NULL;
  END IF;
  BEGIN
    UPDATE rfid_tags
       SET status = 'retired', retired_at = NOW(), retire_reason = 'deleted'
     WHERE collateral_item_id = NEW.id AND status = 'active';
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'rfid_collateral_deleted %: %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_rfid_collateral_deleted ON public.loan_collateral_items;
CREATE TRIGGER trg_rfid_collateral_deleted
AFTER UPDATE OF deleted_at ON public.loan_collateral_items
FOR EACH ROW
WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION public.rfid_collateral_deleted();

-- ── 6. Computed field for the inventory list ───────────────────────────────
-- TRUE = the piece has an active tag; NULL for anyone not staff of its store.
CREATE OR REPLACE FUNCTION public.rfid_tagged(public.inventory_items)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN my_is_staff($1.tenant_id) THEN EXISTS (
    SELECT 1 FROM rfid_tags t
     WHERE t.inventory_item_id = $1.id AND t.tenant_id = $1.tenant_id AND t.status = 'active'
  ) END;
$$;

-- ── 7. tenant_copy_setup (0251's body + 'rfid_enabled' in v_cols) ──────────
CREATE OR REPLACE FUNCTION public.tenant_copy_setup(
  p_from   UUID,
  p_to     UUID,
  p_actor  UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_src UUID := p_from;
  v_dst UUID := p_to;
  v_from public.tenants%ROWTYPE;
  v_to   public.tenants%ROWTYPE;
  v_cols TEXT[] := ARRAY[
    'abandoned_repair_days', 'buy_hold_period_days', 'grace_period_days',
    'collections_slight_days', 'collections_very_days',
    'consignment_enabled', 'consignment_default_commission_pct',
    'custom_quote_default_deposit_pct', 'custom_quote_default_margin_pct',
    'custom_quote_expiry_days', 'custom_quote_labor_rate',
    'custom_quote_min_margin_pct', 'custom_quote_show_cost_breakdown',
    'dashboard_spot_display_pct', 'default_currency',
    'default_loan_interest_rate', 'default_loan_term_days', 'loan_full_periods',
    'min_loan_amount', 'inventory_target_margin_pct', 'live_hold_hours',
    'loyalty_enabled', 'loyalty_earn_rate_loan_interest', 'loyalty_earn_rate_retail',
    'loyalty_redemption_rate', 'loyalty_referral_bonus',
    'ofac_screening_enabled', 'purge_deleted_customer_files',
    'online_order_max', 'online_pickup_enabled', 'online_reservation_minutes',
    'online_ship_enabled', 'ship_flat_rate', 'ship_free_over', 'ship_signature_over',
    'orocut_style_names', 'pawn_ticket_backpage', 'pawn_ticket_print_reverse',
    'pos_quick_sale_layout', 'repair_labor_rate', 'repair_ready_auto_notify',
    'store_accent_color', 'store_credit_enabled', 'store_credit_expiry_days',
    'store_return_policy_en', 'store_return_policy_es',
    'store_shipping_policy_en', 'store_shipping_policy_es',
    'store_tagline_en', 'store_tagline_es', 'tag_cost_code', 'zelle_hold_hours',
    'rfid_enabled'
  ];
  v_set TEXT;
  n_rates INT := 0; n_tax INT := 0; n_terms INT := 0; n_labels INT := 0;
  n_stages INT := 0; n_mat INT := 0; n_vendors INT := 0; n_spot INT := 0;
  n_cats INT := 0; n_tpl INT := 0; n_auto INT := 0; n INT;
  n_crm_rules INT := 0; n_snippets INT := 0;
BEGIN
  IF v_src IS NULL OR v_dst IS NULL OR v_src = v_dst THEN RAISE EXCEPTION 'copy_setup_same_store'; END IF;
  SELECT * INTO v_from FROM public.tenants WHERE id = v_src;
  SELECT * INTO v_to FROM public.tenants WHERE id = v_dst FOR UPDATE;
  IF v_from.id IS NULL OR v_to.id IS NULL THEN RAISE EXCEPTION 'copy_setup_not_found'; END IF;
  IF v_from.tenant_type <> 'shop' OR v_to.tenant_type <> 'shop'
     OR v_from.parent_tenant_id IS DISTINCT FROM v_to.parent_tenant_id
     OR v_to.parent_tenant_id IS NULL THEN
    RAISE EXCEPTION 'copy_setup_not_same_chain';
  END IF;

  -- ── settings (explicit list; a column that is not there is skipped) ──
  SELECT string_agg(format('%I = src.%I', c.column_name, c.column_name), ', ')
    INTO v_set
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'settings'
     AND c.column_name = ANY (v_cols);
  INSERT INTO public.settings (tenant_id) VALUES (v_dst) ON CONFLICT (tenant_id) DO NOTHING;
  EXECUTE format('UPDATE public.settings s SET %s FROM public.settings src
                   WHERE s.tenant_id = $1 AND src.tenant_id = $2', v_set) USING v_dst, v_src;

  -- ── loan rates ──
  IF EXISTS (SELECT 1 FROM public.tenant_loan_rates WHERE tenant_id = v_src AND is_default AND is_active) THEN
    UPDATE public.tenant_loan_rates SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.tenant_loan_rates t
     SET description = s.description, min_monthly_charge = s.min_monthly_charge,
         sort_order = s.sort_order, is_default = s.is_default, updated_by = p_actor
    FROM public.tenant_loan_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND s.is_active AND t.is_active
     AND t.label = s.label AND t.rate_monthly = s.rate_monthly;
  INSERT INTO public.tenant_loan_rates (tenant_id, label, rate_monthly, min_monthly_charge, description, sort_order, is_default, is_active, created_by)
  SELECT v_dst, s.label, s.rate_monthly, s.min_monthly_charge, s.description, s.sort_order, s.is_default, TRUE, p_actor
    FROM public.tenant_loan_rates s
   WHERE s.tenant_id = v_src AND s.is_active
     AND NOT EXISTS (SELECT 1 FROM public.tenant_loan_rates t
                      WHERE t.tenant_id = v_dst AND t.is_active AND t.label = s.label AND t.rate_monthly = s.rate_monthly);
  GET DIAGNOSTICS n_rates = ROW_COUNT;

  -- ── tax lines (the trigger keeps settings.default_tax_rate) ──
  UPDATE public.tax_rates t
     SET rate = s.rate, item_cap = s.item_cap, is_active = s.is_active, updated_by = p_actor
    FROM public.tax_rates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name AND t.level = s.level;
  INSERT INTO public.tax_rates (tenant_id, name, level, rate, item_cap, is_active, created_by)
  SELECT v_dst, s.name, s.level, s.rate, s.item_cap, s.is_active, p_actor
    FROM public.tax_rates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.tax_rates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name AND t.level = s.level);
  GET DIAGNOSTICS n_tax = ROW_COUNT;

  -- ── layaway terms ──
  IF EXISTS (SELECT 1 FROM public.layaway_terms WHERE tenant_id = v_src AND is_default AND deleted_at IS NULL) THEN
    UPDATE public.layaway_terms SET is_default = FALSE WHERE tenant_id = v_dst AND is_default;
  END IF;
  UPDATE public.layaway_terms t
     SET term_days = s.term_days, down_payment_pct = s.down_payment_pct,
         first_payment_days = s.first_payment_days, schedule_kind = s.schedule_kind,
         cancellation_fee_pct = s.cancellation_fee_pct, position = s.position,
         is_active = s.is_active, is_default = s.is_default, updated_by = p_actor
    FROM public.layaway_terms s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.name = s.name;
  INSERT INTO public.layaway_terms (tenant_id, name, term_days, down_payment_pct, first_payment_days, schedule_kind,
                                    cancellation_fee_pct, position, is_active, is_default, created_by)
  SELECT v_dst, s.name, s.term_days, s.down_payment_pct, s.first_payment_days, s.schedule_kind,
         s.cancellation_fee_pct, s.position, s.is_active, s.is_default, p_actor
    FROM public.layaway_terms s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.layaway_terms t WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.name = s.name);
  GET DIAGNOSTICS n_terms = ROW_COUNT;

  -- ── tag layouts ──
  UPDATE public.label_templates t SET is_default = FALSE
   WHERE t.tenant_id = v_dst AND t.is_default AND t.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.label_templates s
                  WHERE s.tenant_id = v_src AND s.kind = t.kind AND s.is_default AND s.deleted_at IS NULL);
  UPDATE public.label_templates t
     SET width_in = s.width_in, height_in = s.height_in, gap_in = s.gap_in, dpi = s.dpi,
         layout = s.layout, fields = s.fields, barcode_payload = s.barcode_payload, is_default = s.is_default
    FROM public.label_templates s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND t.kind = s.kind AND t.name = s.name;
  INSERT INTO public.label_templates (tenant_id, kind, name, width_in, height_in, gap_in, dpi, layout, fields,
                                      barcode_payload, is_default, created_by)
  SELECT v_dst, s.kind, s.name, s.width_in, s.height_in, s.gap_in, s.dpi, s.layout, s.fields,
         s.barcode_payload, s.is_default, p_actor
    FROM public.label_templates s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.label_templates t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND t.kind = s.kind AND t.name = s.name);
  GET DIAGNOSTICS n_labels = ROW_COUNT;

  -- ── repair stages ──
  UPDATE public.repair_stages t
     SET name_es = s.name_es, percent = s.percent, maps_to_statuses = s.maps_to_statuses,
         sort_order = s.sort_order, is_active = s.is_active, updated_by = p_actor
    FROM public.repair_stages s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src
     AND t.name_en = s.name_en AND t.service_type IS NOT DISTINCT FROM s.service_type;
  INSERT INTO public.repair_stages (tenant_id, service_type, name_en, name_es, percent, maps_to_statuses, sort_order, is_active, created_by)
  SELECT v_dst, s.service_type, s.name_en, s.name_es, s.percent, s.maps_to_statuses, s.sort_order, s.is_active, p_actor
    FROM public.repair_stages s
   WHERE s.tenant_id = v_src
     AND NOT EXISTS (SELECT 1 FROM public.repair_stages t
                      WHERE t.tenant_id = v_dst AND t.name_en = s.name_en
                        AND t.service_type IS NOT DISTINCT FROM s.service_type);
  GET DIAGNOSTICS n_stages = ROW_COUNT;

  -- ── bench materials (the list and last cost; no one's balance) ──
  INSERT INTO public.repair_materials (tenant_id, name, last_cost_per_gram, is_active, created_by)
  SELECT v_dst, s.name, s.last_cost_per_gram, s.is_active, p_actor
    FROM public.repair_materials s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.repair_materials t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_mat = ROW_COUNT;

  -- ── vendors ──
  INSERT INTO public.vendors (tenant_id, name, contact_name, phone, email, notes, is_active, created_by)
  SELECT v_dst, s.name, s.contact_name, s.phone, s.email, s.notes, s.is_active, p_actor
    FROM public.vendors s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.vendors t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL AND lower(btrim(t.name)) = lower(btrim(s.name)));
  GET DIAGNOSTICS n_vendors = ROW_COUNT;

  -- ── metal price adjustments ──
  INSERT INTO public.spot_price_overrides (tenant_id, metal_type, purity, multiplier, sell_multiplier, updated_by)
  SELECT v_dst, s.metal_type, s.purity, s.multiplier, s.sell_multiplier, p_actor
    FROM public.spot_price_overrides s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, metal_type, purity)
  DO UPDATE SET multiplier = EXCLUDED.multiplier, sell_multiplier = EXCLUDED.sell_multiplier, updated_by = p_actor;
  GET DIAGNOSTICS n_spot = ROW_COUNT;

  -- ── pawn categories: top level first, then children under the same parent slug ──
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, NULL, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
   WHERE s.tenant_id = v_src AND s.parent_id IS NULL AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n;
  INSERT INTO public.pawn_intake_categories (tenant_id, parent_id, slug, label, icon, sort_order, requires_ffl, ncic_code, is_active)
  SELECT v_dst, tp.id, s.slug, s.label, s.icon, s.sort_order, s.requires_ffl, s.ncic_code, s.is_active
    FROM public.pawn_intake_categories s
    JOIN public.pawn_intake_categories sp ON sp.id = s.parent_id
    JOIN public.pawn_intake_categories tp ON tp.tenant_id = v_dst AND tp.parent_id IS NULL AND tp.slug = sp.slug
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::UUID), slug)
  DO UPDATE SET label = EXCLUDED.label, icon = EXCLUDED.icon, sort_order = EXCLUDED.sort_order,
                requires_ffl = EXCLUDED.requires_ffl, ncic_code = EXCLUDED.ncic_code,
                is_active = EXCLUDED.is_active, deleted_at = NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  n_cats := n_cats + n;

  -- ── message templates + automatic messages ──
  INSERT INTO public.message_templates (tenant_id, kind, language, channel, subject, body, whatsapp_content_sid, is_enabled, created_by)
  SELECT v_dst, s.kind, s.language, s.channel, s.subject, s.body, s.whatsapp_content_sid, s.is_enabled, p_actor
    FROM public.message_templates s WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
  ON CONFLICT (tenant_id, kind, language, channel)
  DO UPDATE SET subject = EXCLUDED.subject, body = EXCLUDED.body,
                whatsapp_content_sid = EXCLUDED.whatsapp_content_sid,
                is_enabled = EXCLUDED.is_enabled, deleted_at = NULL, updated_by = p_actor;
  GET DIAGNOSTICS n_tpl = ROW_COUNT;

  INSERT INTO public.comm_automations (tenant_id, kind, is_enabled, offset_days, updated_by)
  SELECT v_dst, s.kind, s.is_enabled, s.offset_days, p_actor FROM public.comm_automations s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, kind)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days, updated_by = p_actor;
  GET DIAGNOSTICS n_auto = ROW_COUNT;

  -- ── Sales CRM (0251): the automatic follow-ups' settings, then the ready-made messages ──
  INSERT INTO public.clienteling_rules (tenant_id, rule_key, is_enabled, offset_days, min_amount, updated_by)
  SELECT v_dst, s.rule_key, s.is_enabled, s.offset_days, s.min_amount, p_actor
    FROM public.clienteling_rules s WHERE s.tenant_id = v_src
  ON CONFLICT (tenant_id, rule_key)
  DO UPDATE SET is_enabled = EXCLUDED.is_enabled, offset_days = EXCLUDED.offset_days,
                min_amount = EXCLUDED.min_amount, updated_by = p_actor, updated_at = now();
  GET DIAGNOSTICS n_crm_rules = ROW_COUNT;

  UPDATE public.clienteling_snippets t
     SET body_en = s.body_en, body_es = s.body_es, is_active = s.is_active, updated_by = p_actor
    FROM public.clienteling_snippets s
   WHERE t.tenant_id = v_dst AND s.tenant_id = v_src AND t.deleted_at IS NULL AND s.deleted_at IS NULL
     AND lower(btrim(t.title)) = lower(btrim(s.title));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n;
  INSERT INTO public.clienteling_snippets (tenant_id, title, body_en, body_es, is_active, created_by, updated_by)
  SELECT v_dst, s.title, s.body_en, s.body_es, s.is_active, p_actor, p_actor
    FROM public.clienteling_snippets s
   WHERE s.tenant_id = v_src AND s.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.clienteling_snippets t
                      WHERE t.tenant_id = v_dst AND t.deleted_at IS NULL
                        AND lower(btrim(t.title)) = lower(btrim(s.title)));
  GET DIAGNOSTICS n = ROW_COUNT;
  n_snippets := n_snippets + n;

  INSERT INTO public.audit_log (tenant_id, user_id, action, table_name, record_id, changes)
  VALUES (v_dst, p_actor, 'update', 'settings', v_dst, jsonb_build_object(
    'copied_setup_from', v_src, 'settings_columns', cardinality(v_cols),
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets));

  RETURN jsonb_build_object(
    'loan_rates', n_rates, 'tax_lines', n_tax, 'layaway_terms', n_terms, 'tag_layouts', n_labels,
    'repair_stages', n_stages, 'bench_materials', n_mat, 'vendors', n_vendors,
    'metal_adjustments', n_spot, 'pawn_categories', n_cats, 'message_templates', n_tpl,
    'automatic_messages', n_auto, 'sales_crm_rules', n_crm_rules, 'ready_made_messages', n_snippets);
END;
$$;
REVOKE ALL ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_copy_setup(UUID, UUID, UUID) TO service_role;

-- ── 8. Locks (rule 53) ──────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.rfid_canonical_code(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_link_tag(UUID, UUID, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_retire_tag(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_resolve(UUID, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_inventory_lifecycle() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_forfeit_repoint() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_loan_lifecycle() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_collateral_deleted() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION count_add_reads(UUID, UUID, UUID, TEXT[], TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION count_findings(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rfid_tagged(public.inventory_items) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rfid_canonical_code(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.rfid_link_tag(UUID, UUID, TEXT, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.rfid_retire_tag(UUID, UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.rfid_resolve(UUID, TEXT[]) TO service_role;
GRANT EXECUTE ON FUNCTION count_add_reads(UUID, UUID, UUID, TEXT[], TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION count_findings(UUID) TO service_role;
-- The computed field is read by a signed-in clerk's own list query; it checks
-- the caller inside (my_is_staff).
GRANT EXECUTE ON FUNCTION public.rfid_tagged(public.inventory_items) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
