-- 0316 — Text campaign TEMPLATES (Eddy, 2026-12-18: "make templates for
-- campaigns also"). A store keeps the words it sends again and again (a
-- Christmas sale, "we buy gold"…) and starts a new campaign from one.
-- Sol also offers ready-made starters (code: STARTER_TEMPLATES in
-- src/lib/campaigns/templates.ts) — they are not rows.
--
-- Never deleted: removed once (deleted_at / deleted_by). The words follow the
-- campaign's own limits (1–600 characters, name 1–80). RLS on, NO policy:
-- service role after the permission check (customers.text_campaigns).

CREATE TABLE IF NOT EXISTS public.text_campaign_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  body_en     text NOT NULL CHECK (length(btrim(body_en)) BETWEEN 1 AND 600),
  body_es     text CHECK (body_es IS NULL OR length(btrim(body_es)) BETWEEN 1 AND 600),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES auth.users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES auth.users(id),
  deleted_at  timestamptz,
  deleted_by  uuid REFERENCES auth.users(id),
  CONSTRAINT text_campaign_templates_removed CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_text_campaign_templates_tenant
  ON public.text_campaign_templates (tenant_id, lower(name)) WHERE deleted_at IS NULL;
ALTER TABLE public.text_campaign_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.text_campaign_templates FROM anon, authenticated;

-- No delete; a removed template stays removed; the store never changes.
CREATE OR REPLACE FUNCTION public.text_campaign_templates_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
      RAISE EXCEPTION 'text_campaign_template_no_delete' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tenant_id <> OLD.tenant_id OR NEW.created_at <> OLD.created_at OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'text_campaign_template_frozen' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'text_campaign_template_removed' USING ERRCODE = 'P0001';
    END IF;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.text_campaign_templates_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_text_campaign_templates_guard ON public.text_campaign_templates;
CREATE TRIGGER trg_text_campaign_templates_guard
  BEFORE UPDATE OR DELETE ON public.text_campaign_templates
  FOR EACH ROW EXECUTE FUNCTION public.text_campaign_templates_guard();
