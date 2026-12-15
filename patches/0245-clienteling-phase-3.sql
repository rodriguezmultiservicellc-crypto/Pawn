-- 0245 — Sales CRM (clienteling), phase 3: contacts and ready-made messages
-- (Eddy, 2026-12-15; spec
-- docs/superpowers/specs/2026-12-14-sales-crm-clienteling-design.md).
-- Apply AFTER 0244.
--
-- 1. customer_touches: a contact a PERSON made with a customer — a call or a
--    visit they logged, a text or an email they sent. Append-only. A logged
--    call or visit can be removed ONCE; a sent message never. RLS on, NO
--    policy. The kinds and outcomes are also in src/lib/clienteling/touches.ts.
-- 2. clienteling_snippets: the store's ready-made messages. Never hard-deleted.
--    RLS on, NO policy.
-- 3. A merged customer's touches follow the kept customer.
--
-- Rollback: re-run 0243's clienteling_follow_merge; DROP TABLE
-- clienteling_snippets, customer_touches (their triggers and guard functions
-- go with them: DROP FUNCTION clienteling_snippets_guard, customer_touches_guard).
-- ============================================================================

-- 1. Contacts -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_touches (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id),
  customer_id    UUID NOT NULL REFERENCES public.customers(id),
  -- The follow-up this contact was made for, when there was one.
  followup_id    UUID REFERENCES public.customer_followups(id),
  -- The list is also TOUCH_KINDS in src/lib/clienteling/touches.ts.
  kind           TEXT NOT NULL CHECK (kind IN ('call', 'visit', 'text', 'email')),
  outcome        TEXT NOT NULL,
  body           TEXT CHECK (body IS NULL OR length(body) <= 2000),
  -- A text / email touch points at the message that went out: that row holds
  -- its words and whether it was delivered.
  message_log_id UUID REFERENCES public.message_log(id),
  by_user        UUID NOT NULL REFERENCES auth.users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  deleted_by     UUID REFERENCES auth.users(id),
  -- Also TOUCH_OUTCOMES in src/lib/clienteling/touches.ts.
  CONSTRAINT customer_touches_outcome CHECK (
       (kind = 'call'  AND outcome IN ('reached', 'voicemail', 'no_answer', 'wrong_number'))
    OR (kind = 'visit' AND outcome IN ('came_in', 'no_show'))
    OR (kind IN ('text', 'email') AND outcome IN ('sent', 'failed'))
  ),
  CONSTRAINT customer_touches_message CHECK ((kind IN ('text', 'email')) = (message_log_id IS NOT NULL)),
  CONSTRAINT customer_touches_removed CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_touches_customer
  ON public.customer_touches (tenant_id, customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_customer_touches_message
  ON public.customer_touches (message_log_id) WHERE message_log_id IS NOT NULL;
ALTER TABLE public.customer_touches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_touches FROM anon, authenticated;

-- Written once. The only changes ever allowed: the one-time removal of a
-- logged call or visit, and a merge moving it to the kept customer.
CREATE OR REPLACE FUNCTION public.customer_touches_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_merged BOOLEAN := FALSE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM customers c
                    WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_store' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.followup_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM customer_followups f
          WHERE f.id = NEW.followup_id AND f.tenant_id = NEW.tenant_id
            AND f.customer_id = NEW.customer_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_followup' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.message_log_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM message_log m
          WHERE m.id = NEW.message_log_id AND m.tenant_id = NEW.tenant_id
            AND m.customer_id = NEW.customer_id) THEN
      RAISE EXCEPTION 'customer_touch_wrong_message' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.followup_id IS DISTINCT FROM OLD.followup_id
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.outcome IS DISTINCT FROM OLD.outcome
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.message_log_id IS DISTINCT FROM OLD.message_log_id
     OR NEW.by_user IS DISTINCT FROM OLD.by_user
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    SELECT EXISTS (
      SELECT 1 FROM customers c
       WHERE c.id = OLD.customer_id AND c.merged_into_id = NEW.customer_id
         AND c.tenant_id = OLD.tenant_id
    ) INTO v_merged;
    IF NOT v_merged THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
     OR NEW.deleted_by IS DISTINCT FROM OLD.deleted_by THEN
    -- Removed once; never un-removed; a sent message is never removed.
    IF OLD.deleted_at IS NOT NULL OR NEW.deleted_at IS NULL OR OLD.message_log_id IS NOT NULL THEN
      RAISE EXCEPTION 'customer_touch_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_customer_touches_guard ON public.customer_touches;
CREATE TRIGGER trg_customer_touches_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.customer_touches
FOR EACH ROW EXECUTE FUNCTION public.customer_touches_guard();
REVOKE ALL ON FUNCTION public.customer_touches_guard() FROM PUBLIC, anon, authenticated;

-- 2. Ready-made messages ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.clienteling_snippets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id),
  title      TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 60),
  -- 600 = the longest text the Sales CRM sends (TEXT_MAX in messages.ts).
  body_en    TEXT NOT NULL CHECK (length(btrim(body_en)) BETWEEN 1 AND 600),
  -- NULL = a Spanish-speaking customer gets the English one.
  body_es    TEXT CHECK (body_es IS NULL OR length(btrim(body_es)) BETWEEN 1 AND 600),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES auth.users(id),
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID REFERENCES auth.users(id),
  CONSTRAINT clienteling_snippets_removed CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_clienteling_snippets_store
  ON public.clienteling_snippets (tenant_id) WHERE deleted_at IS NULL;
ALTER TABLE public.clienteling_snippets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.clienteling_snippets FROM anon, authenticated;

-- Never hard-deleted; a removed one never changes again.
CREATE OR REPLACE FUNCTION public.clienteling_snippets_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'clienteling_snippet_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.deleted_at IS NOT NULL
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'clienteling_snippet_frozen' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_clienteling_snippets_guard ON public.clienteling_snippets;
CREATE TRIGGER trg_clienteling_snippets_guard
BEFORE UPDATE OR DELETE ON public.clienteling_snippets
FOR EACH ROW EXECUTE FUNCTION public.clienteling_snippets_guard();
REVOKE ALL ON FUNCTION public.clienteling_snippets_guard() FROM PUBLIC, anon, authenticated;

-- 3. Merge ------------------------------------------------------------------------
-- 0243's function, plus the touches.
CREATE OR REPLACE FUNCTION public.clienteling_follow_merge()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kept_sp UUID;
BEGIN
  IF NEW.merged_into_id IS NULL OR OLD.merged_into_id IS NOT DISTINCT FROM NEW.merged_into_id THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers k
                  WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  UPDATE customer_dates
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_followups
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  UPDATE customer_touches
     SET customer_id = NEW.merged_into_id
   WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;

  INSERT INTO customer_preferences
    (customer_id, tenant_id, ring_size, partner_name, partner_ring_size, metals,
     style_notes, budget_min, budget_max, no_followups, updated_by)
  SELECT NEW.merged_into_id, p.tenant_id, p.ring_size, p.partner_name, p.partner_ring_size, p.metals,
         p.style_notes, p.budget_min, p.budget_max, p.no_followups, p.updated_by
    FROM customer_preferences p
   WHERE p.customer_id = NEW.id AND p.tenant_id = NEW.tenant_id
  ON CONFLICT (customer_id) DO UPDATE SET
    ring_size         = COALESCE(customer_preferences.ring_size, EXCLUDED.ring_size),
    partner_name      = COALESCE(customer_preferences.partner_name, EXCLUDED.partner_name),
    partner_ring_size = COALESCE(customer_preferences.partner_ring_size, EXCLUDED.partner_ring_size),
    metals            = CASE WHEN cardinality(customer_preferences.metals) = 0
                             THEN EXCLUDED.metals ELSE customer_preferences.metals END,
    style_notes       = COALESCE(customer_preferences.style_notes, EXCLUDED.style_notes),
    budget_min        = COALESCE(customer_preferences.budget_min, EXCLUDED.budget_min),
    budget_max        = COALESCE(customer_preferences.budget_max, EXCLUDED.budget_max),
    no_followups      = customer_preferences.no_followups OR EXCLUDED.no_followups,
    updated_at        = now()
  WHERE customer_preferences.tenant_id = EXCLUDED.tenant_id;

  IF NEW.salesperson_id IS NOT NULL AND clienteling_is_staff(NEW.tenant_id, NEW.salesperson_id) THEN
    SELECT c.salesperson_id INTO v_kept_sp
      FROM customers c
     WHERE c.id = NEW.merged_into_id AND c.tenant_id = NEW.tenant_id;
    IF v_kept_sp IS NULL THEN
      INSERT INTO customer_salesperson_events (tenant_id, customer_id, from_user, to_user, how, by_user)
      VALUES (NEW.tenant_id, NEW.merged_into_id, NULL, NEW.salesperson_id, 'merge', NEW.updated_by);
      PERFORM set_config('app.clienteling_assign', 'on', true);
      UPDATE customers
         SET salesperson_id = NEW.salesperson_id, salesperson_assigned_at = now()
       WHERE id = NEW.merged_into_id AND tenant_id = NEW.tenant_id;
      PERFORM set_config('app.clienteling_assign', 'off', true);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.clienteling_follow_merge() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
