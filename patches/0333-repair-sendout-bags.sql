-- 0333: repair send-out BAGS (Eddy, 2026-12-19: "continue with repairs";
-- plan docs/superpowers/plans/2026-12-19-repair-handoff.md, R2).
--
-- A bag = one trip to one workshop carrying several tickets' pieces, with
-- ONE printed list. Each ticket in it is still its own send-out (SO-, rule
-- 90): weights, quote, receive back and bill stay per send-out. The bag only
-- groups them.
--
--   repair_sendout_bags   BG-######, the workshop, a note, who / when.
--   repair_sendouts.bag_id   set once, by repair_sendout_bag_create only.
--
-- Written ONLY by repair_sendout_bag_create() (all or nothing: one refused
-- send-out refuses the whole bag). RLS on, NO policy. No policy touched.

CREATE TABLE IF NOT EXISTS public.repair_sendout_bags (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  vendor_id   UUID NOT NULL REFERENCES public.vendors(id),
  bag_number  TEXT NOT NULL,
  notes       TEXT CHECK (notes IS NULL OR length(notes) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  UUID REFERENCES auth.users(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repair_sendout_bags_number ON public.repair_sendout_bags (tenant_id, bag_number);
CREATE INDEX IF NOT EXISTS idx_repair_sendout_bags_tenant ON public.repair_sendout_bags (tenant_id, created_at DESC);
ALTER TABLE public.repair_sendout_bags ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.repair_sendouts ADD COLUMN IF NOT EXISTS bag_id UUID REFERENCES public.repair_sendout_bags(id);
CREATE INDEX IF NOT EXISTS idx_repair_sendouts_bag ON public.repair_sendouts (bag_id) WHERE bag_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.repair_sendout_bags_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001'; END IF;
  IF current_setting('app.repair_sendout_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_sendout_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repair_sendout_bags_guard ON public.repair_sendout_bags;
CREATE TRIGGER trg_repair_sendout_bags_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.repair_sendout_bags
  FOR EACH ROW EXECUTE FUNCTION public.repair_sendout_bags_guard();

-- bag_id: set once (0331's guard + bag_id frozen once set).
CREATE OR REPLACE FUNCTION public.repair_sendouts_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.repair_sendout_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'repair_sendout_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.ticket_id, NEW.vendor_id, NEW.sendout_number, NEW.sent_at, NEW.sent_by, NEW.previous_id)
       IS DISTINCT FROM (OLD.tenant_id, OLD.ticket_id, OLD.vendor_id, OLD.sendout_number, OLD.sent_at, OLD.sent_by, OLD.previous_id)
       OR (OLD.bag_id IS NOT NULL AND NEW.bag_id IS DISTINCT FROM OLD.bag_id) THEN
      RAISE EXCEPTION 'repair_sendout_append_only' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.status <> 'out' THEN
      RAISE EXCEPTION 'repair_sendout_ended' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- p_tickets: [ { ticket_id, items: [ { line_item_id, weight_out } ], work?, declared_value? } ]
CREATE OR REPLACE FUNCTION public.repair_sendout_bag_create(
  p_tenant UUID, p_actor UUID, p_vendor UUID, p_tickets JSONB, p_expected_back DATE, p_notes TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  tk JSONB;
  r JSONB;
  v_bag UUID;
  v_number TEXT;
  v_out JSONB := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_tickets) <> 'array' OR jsonb_array_length(p_tickets) = 0 OR jsonb_array_length(p_tickets) > 100 THEN
    RAISE EXCEPTION 'repair_sendout_items_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 500 THEN RAISE EXCEPTION 'repair_sendout_text_too_long' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(DISTINCT e->>'ticket_id') FROM jsonb_array_elements(p_tickets) e) <> jsonb_array_length(p_tickets) THEN
    RAISE EXCEPTION 'repair_sendout_items_invalid' USING ERRCODE = 'P0001';
  END IF;

  v_number := 'BG-' || lpad(next_tenant_counter(p_tenant, 'repair_sendout_bag')::TEXT, 6, '0');
  PERFORM set_config('app.repair_sendout_write', 'on', true);
  INSERT INTO repair_sendout_bags (tenant_id, vendor_id, bag_number, notes, created_by)
  VALUES (p_tenant, p_vendor, v_number, NULLIF(btrim(coalesce(p_notes, '')), ''), p_actor)
  RETURNING id INTO v_bag;

  FOR tk IN SELECT * FROM jsonb_array_elements(p_tickets) LOOP
    -- The same checks and writes as a single send-out (rule 90).
    r := repair_sendout_create(
      p_tenant, p_actor, NULLIF(tk->>'ticket_id', '')::UUID, p_vendor, tk->'items',
      tk->>'work', p_expected_back, NULLIF(tk->>'declared_value', '')::NUMERIC, NULL, NULL, '[]'::jsonb);
    PERFORM set_config('app.repair_sendout_write', 'on', true);
    UPDATE repair_sendouts SET bag_id = v_bag WHERE id = (r->>'id')::UUID;
    v_out := v_out || r;
  END LOOP;
  PERFORM set_config('app.repair_sendout_write', 'off', true);
  RETURN jsonb_build_object('id', v_bag, 'number', v_number, 'sendouts', v_out);
END $$;

REVOKE ALL ON FUNCTION public.repair_sendout_bag_create(UUID, UUID, UUID, JSONB, DATE, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.repair_sendout_bags_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.repair_sendout_bag_create(UUID, UUID, UUID, JSONB, DATE, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
