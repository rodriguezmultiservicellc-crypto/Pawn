-- ───────────────────────────────────────────────────────────────────────────
-- 0237 — "Request approval" on a repair ticket tells the customer the quote
--        (Eddy, 2026-12-11: the button only changed the status; nobody was
--        contacted)
-- ───────────────────────────────────────────────────────────────────────────
-- Apply to: project kjyaxfwlggxiqijiiuna AFTER 0236. No table, no RLS policy
-- touched.
--
-- Templates: 'repair_quote' SMS / email / WhatsApp, EN + ES, for every tenant
-- and every new one, editable in Settings → Communications. Variables:
-- {{shop_name}}, {{customer_first_name}}, {{ticket_number}}, {{amount}} (the
-- quote). Sent by requestApprovalAction through dispatchMessage (rule 39: no
-- text without the customer's yes; not sent while automatic messages are
-- stopped on the ticket). The customer answers by calling or coming in — the
-- clerk then presses Approve.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS trg_tenant_after_insert_seed_repair_quote ON tenants;
--   DROP FUNCTION IF EXISTS tenant_after_insert_seed_repair_quote(), seed_repair_quote_templates(uuid);
--   DELETE FROM message_templates WHERE kind = 'repair_quote';
-- ───────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION seed_repair_quote_templates(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nl CONSTANT TEXT := E'\n\n';
BEGIN
  INSERT INTO message_templates (tenant_id, kind, language, channel, body, is_enabled) VALUES
    (p_tenant_id, 'repair_quote', 'en', 'sms',
     '{{shop_name}}: the quote for your repair {{ticket_number}} is {{amount}}. Call or visit us to approve it and we will start the work.', TRUE),
    (p_tenant_id, 'repair_quote', 'es', 'sms',
     '{{shop_name}}: el presupuesto de su reparación {{ticket_number}} es {{amount}}. Llámenos o visítenos para aprobarlo y empezamos el trabajo.', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, subject, body, is_enabled) VALUES
    (p_tenant_id, 'repair_quote', 'en', 'email',
     'The quote for your repair {{ticket_number}}',
     'Hi {{customer_first_name}},'||nl||'The quote for your repair {{ticket_number}} at {{shop_name}} is {{amount}}.'||nl||'Please call or visit us to approve it and we will start the work.'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'repair_quote', 'es', 'email',
     'El presupuesto de su reparación {{ticket_number}}',
     'Hola {{customer_first_name}},'||nl||'El presupuesto de su reparación {{ticket_number}} en {{shop_name}} es {{amount}}.'||nl||'Llámenos o visítenos para aprobarlo y empezamos el trabajo.'||nl||'— {{shop_name}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, body, whatsapp_content_sid, is_enabled) VALUES
    (p_tenant_id, 'repair_quote', 'en', 'whatsapp',
     '{{shop_name}}: the quote for your repair {{ticket_number}} is {{amount}}. Call or visit us to approve it.', NULL, FALSE),
    (p_tenant_id, 'repair_quote', 'es', 'whatsapp',
     '{{shop_name}}: el presupuesto de su reparación {{ticket_number}} es {{amount}}. Llámenos o visítenos para aprobarlo.', NULL, FALSE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION seed_repair_quote_templates(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION seed_repair_quote_templates(UUID) TO service_role;

CREATE OR REPLACE FUNCTION tenant_after_insert_seed_repair_quote()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM seed_repair_quote_templates(NEW.id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION tenant_after_insert_seed_repair_quote() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tenant_after_insert_seed_repair_quote ON tenants;
CREATE TRIGGER trg_tenant_after_insert_seed_repair_quote
AFTER INSERT ON tenants
FOR EACH ROW EXECUTE FUNCTION tenant_after_insert_seed_repair_quote();

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM tenants LOOP
    PERFORM seed_repair_quote_templates(r.id);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- VERIFY
--   SELECT count(*) FROM message_templates WHERE kind = 'repair_quote'; → 6 per tenant
