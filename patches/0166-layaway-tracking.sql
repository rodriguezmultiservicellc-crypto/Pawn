-- ───────────────────────────────────────────────────────────────────────────
-- 0166 — Customer page for a layaway (Eddy, 2026-12-01: "theres a customer
--        link in pawn but there is none in layaways")
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0165. No existing RLS policy
-- touched.
--
-- /l/<token>, no login, the layaway twin of the pawn page (/p/<token>,
-- patches/0127): the shop, the layaway number and status, the total, what is
-- paid, the balance, the next payment due and the final date, the items with
-- their photos and the payments — never the customer's identity.
--
-- layaway_public_links: same shape and rules as loan_public_links — one live
-- link per layaway, "New link" revokes the old one, "Revoke" ends it; token
-- 32 hex. RLS enabled with NO policy: service role only, after the role
-- check. The public page resolves the token with the service role; the token
-- is the ONLY input and the tenant comes from it (rule 8).
--
-- Templates: 'layaway_tracking_link' SMS / email / WhatsApp, EN + ES, for
-- every tenant and every new one, editable in Settings → Communications.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS trg_tenant_after_insert_seed_layaway_tracking ON tenants;
--   DROP FUNCTION IF EXISTS tenant_after_insert_seed_layaway_tracking(), seed_layaway_tracking_templates(uuid);
--   DELETE FROM message_templates WHERE kind = 'layaway_tracking_link';
--   DROP TABLE IF EXISTS public.layaway_public_links;
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.layaway_public_links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  layaway_id  UUID NOT NULL REFERENCES public.layaways(id) ON DELETE CASCADE,
  token       TEXT NOT NULL CHECK (token ~ '^[0-9a-f]{32}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  UUID REFERENCES auth.users(id),
  revoked_at  TIMESTAMPTZ,
  revoked_by  UUID REFERENCES auth.users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_layaway_public_links_token ON public.layaway_public_links(token);
CREATE UNIQUE INDEX IF NOT EXISTS uq_layaway_public_links_live
  ON public.layaway_public_links(layaway_id) WHERE revoked_at IS NULL;

COMMENT ON TABLE public.layaway_public_links IS
  'The customer page link of a layaway (/l/<token>, patches/0166). One live link per layaway; revoked_at ends it. Service role only.';

ALTER TABLE public.layaway_public_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.layaway_public_links FROM anon, authenticated;

-- ── Templates ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION seed_layaway_tracking_templates(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nl CONSTANT TEXT := E'\n\n';
BEGIN
  INSERT INTO message_templates (tenant_id, kind, language, channel, body, is_enabled) VALUES
    (p_tenant_id, 'layaway_tracking_link', 'en', 'sms',
     '{{shop_name}}: see your layaway {{layaway_number}}, what is paid and the balance here: {{tracking_link}}', TRUE),
    (p_tenant_id, 'layaway_tracking_link', 'es', 'sms',
     '{{shop_name}}: vea su apartado {{layaway_number}}, lo pagado y el saldo aquí: {{tracking_link}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, subject, body, is_enabled) VALUES
    (p_tenant_id, 'layaway_tracking_link', 'en', 'email',
     'Your layaway {{layaway_number}}',
     'Hi {{customer_first_name}},'||nl||'You can see your layaway {{layaway_number}} at {{shop_name}} any time here — the items, what is paid, the balance and when the next payment is due: {{tracking_link}}'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'layaway_tracking_link', 'es', 'email',
     'Su apartado {{layaway_number}}',
     'Hola {{customer_first_name}},'||nl||'Puede ver su apartado {{layaway_number}} en {{shop_name}} en cualquier momento aquí: la mercancía, lo pagado, el saldo y cuándo vence el próximo pago: {{tracking_link}}'||nl||'— {{shop_name}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, body, whatsapp_content_sid, is_enabled) VALUES
    (p_tenant_id, 'layaway_tracking_link', 'en', 'whatsapp',
     '{{shop_name}}: see your layaway {{layaway_number}} here: {{tracking_link}}', NULL, FALSE),
    (p_tenant_id, 'layaway_tracking_link', 'es', 'whatsapp',
     '{{shop_name}}: vea su apartado {{layaway_number}} aquí: {{tracking_link}}', NULL, FALSE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION seed_layaway_tracking_templates(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION seed_layaway_tracking_templates(UUID) TO service_role;

CREATE OR REPLACE FUNCTION tenant_after_insert_seed_layaway_tracking()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM seed_layaway_tracking_templates(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tenant_after_insert_seed_layaway_tracking ON tenants;
CREATE TRIGGER trg_tenant_after_insert_seed_layaway_tracking
AFTER INSERT ON tenants
FOR EACH ROW EXECUTE FUNCTION tenant_after_insert_seed_layaway_tracking();

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM tenants LOOP
    PERFORM seed_layaway_tracking_templates(r.id);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFY
--   SELECT count(*) FROM pg_policies WHERE tablename = 'layaway_public_links';   → 0
--   SELECT count(*) FROM message_templates WHERE kind = 'layaway_tracking_link'; → 6 per tenant
