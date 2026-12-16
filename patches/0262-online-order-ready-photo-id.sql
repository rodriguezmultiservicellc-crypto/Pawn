-- 0262 — Ready-for-pickup messages: the photo ID reminder (Eddy, 2026-12-16)
--
-- "The ready for pickup email have it have a qr code … remind the customer
-- that a photo ID is needed to pick up the order. Add it to the SMS version
-- too (short)."
--
-- The EMAIL's QR code, order number and photo ID line are added by the
-- program under the template's words (src/lib/store/pickup-code.ts), so every
-- shop gets them, edited template or not. This patch changes the DEFAULT
-- words of the online_order_ready SMS + email (EN + ES):
--   SMS    the photo ID line, worded like the email's block.
--   email  no ID sentence of its own (the block under it says it, next to
--          the code) — it keeps the signature note.
--
-- seed_online_order_templates(tenant) now REPLACES those four rows only
-- while the shop never edited them, as seed_loan_reminder_templates does
-- (patches/0143: updated_by IS NULL) — OR while the row still holds the 0078
-- default word for word (a bulk save stamped updated_by on rows nobody
-- changed; their wording is still ours, not the shop's). Any other wording is
-- kept. Every other online-order template stays ON CONFLICT DO NOTHING.
-- Run for every tenant now; new tenants get it from the existing trigger.
-- WhatsApp rows are untouched (they need a Twilio-approved template).
--
-- Rollback: re-run section 7 of patches/0078 (the old function); the
-- replaced rows keep the new words until edited.

CREATE OR REPLACE FUNCTION seed_online_order_templates(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nl CONSTANT TEXT := E'\n\n';
BEGIN
  -- Unchanged since 0078.
  INSERT INTO message_templates (tenant_id, kind, language, channel, body, is_enabled) VALUES
    (p_tenant_id, 'online_order_confirmed', 'en', 'sms', '{{shop_name}}: thank you! Order {{order_number}} ({{amount}}) is confirmed. Status: {{order_link}}', TRUE),
    (p_tenant_id, 'online_order_confirmed', 'es', 'sms', '{{shop_name}}: ¡gracias! Su pedido {{order_number}} ({{amount}}) está confirmado. Estado: {{order_link}}', TRUE),
    (p_tenant_id, 'online_order_shipped', 'en', 'sms', '{{shop_name}}: order {{order_number}} shipped via {{carrier}}, tracking {{tracking_number}}. {{order_link}}', TRUE),
    (p_tenant_id, 'online_order_shipped', 'es', 'sms', '{{shop_name}}: su pedido {{order_number}} fue enviado por {{carrier}}, rastreo {{tracking_number}}. {{order_link}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, subject, body, is_enabled) VALUES
    (p_tenant_id, 'online_order_confirmed', 'en', 'email', 'Order {{order_number}} confirmed — {{shop_name}}',
     'Hi {{customer_first_name}},'||nl||'Thank you for your order {{order_number}} ({{amount}}). We will let you know as soon as it is {{fulfillment_next}}.'||nl||'Order status: {{order_link}}'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'online_order_confirmed', 'es', 'email', 'Pedido {{order_number}} confirmado — {{shop_name}}',
     'Hola {{customer_first_name}},'||nl||'Gracias por su pedido {{order_number}} ({{amount}}). Le avisaremos en cuanto esté {{fulfillment_next}}.'||nl||'Estado del pedido: {{order_link}}'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'online_order_shipped', 'en', 'email', 'Order {{order_number}} has shipped — {{shop_name}}',
     'Hi {{customer_first_name}},'||nl||'Your order {{order_number}} shipped via {{carrier}}. Tracking number: {{tracking_number}}.'||nl||'{{order_link}}'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'online_order_shipped', 'es', 'email', 'Su pedido {{order_number}} fue enviado — {{shop_name}}',
     'Hola {{customer_first_name}},'||nl||'Su pedido {{order_number}} fue enviado por {{carrier}}. Número de rastreo: {{tracking_number}}.'||nl||'{{order_link}}'||nl||'— {{shop_name}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  -- Ready for pickup (0262): replaced while never edited, or still 0078's words.
  INSERT INTO message_templates AS m (tenant_id, kind, language, channel, subject, body, is_enabled) VALUES
    (p_tenant_id, 'online_order_ready', 'en', 'sms', NULL,
     '{{shop_name}}: order {{order_number}} is ready for pickup. Bring a photo ID — we need to see it to hand over your order. {{order_link}}', TRUE),
    (p_tenant_id, 'online_order_ready', 'es', 'sms', NULL,
     '{{shop_name}}: su pedido {{order_number}} está listo para recoger. Traiga una identificación con foto: la necesitamos para entregarle su pedido. {{order_link}}', TRUE),
    (p_tenant_id, 'online_order_ready', 'en', 'email', 'Order {{order_number}} is ready for pickup — {{shop_name}}',
     'Hi {{customer_first_name}},'||nl||'Your order {{order_number}} is ready for pickup. We will ask for a signature at handover.'||nl||'{{order_link}}'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'online_order_ready', 'es', 'email', 'Su pedido {{order_number}} está listo — {{shop_name}}',
     'Hola {{customer_first_name}},'||nl||'Su pedido {{order_number}} está listo para recoger. Le pediremos una firma al entregarlo.'||nl||'{{order_link}}'||nl||'— {{shop_name}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO UPDATE
    SET subject = EXCLUDED.subject, body = EXCLUDED.body
    WHERE m.deleted_at IS NULL
      AND (
        m.updated_by IS NULL
        OR (m.channel = 'sms' AND m.language = 'en'
            AND m.body = '{{shop_name}}: order {{order_number}} is ready for pickup. Bring a photo ID. {{order_link}}')
        OR (m.channel = 'sms' AND m.language = 'es'
            AND m.body = '{{shop_name}}: su pedido {{order_number}} está listo para recoger. Traiga una identificación con foto. {{order_link}}')
        OR (m.channel = 'email' AND m.language = 'en'
            AND m.subject IS NOT DISTINCT FROM 'Order {{order_number}} is ready for pickup — {{shop_name}}'
            AND m.body = 'Hi {{customer_first_name}},'||nl||'Your order {{order_number}} is ready for pickup. Please bring a photo ID; we will ask for a signature at handover.'||nl||'{{order_link}}'||nl||'— {{shop_name}}')
        OR (m.channel = 'email' AND m.language = 'es'
            AND m.subject IS NOT DISTINCT FROM 'Su pedido {{order_number}} está listo — {{shop_name}}'
            AND m.body = 'Hola {{customer_first_name}},'||nl||'Su pedido {{order_number}} está listo para recoger. Traiga una identificación con foto; le pediremos una firma al entregarlo.'||nl||'{{order_link}}'||nl||'— {{shop_name}}')
      );

  INSERT INTO message_templates (tenant_id, kind, language, channel, body, whatsapp_content_sid, is_enabled)
  SELECT p_tenant_id, k, l, 'whatsapp', b, NULL, FALSE
    FROM (VALUES
      ('online_order_confirmed'::message_kind, 'en', '{{shop_name}}: order {{order_number}} confirmed. {{order_link}}'),
      ('online_order_confirmed'::message_kind, 'es', '{{shop_name}}: pedido {{order_number}} confirmado. {{order_link}}'),
      ('online_order_ready'::message_kind,     'en', '{{shop_name}}: order {{order_number}} is ready for pickup. {{order_link}}'),
      ('online_order_ready'::message_kind,     'es', '{{shop_name}}: su pedido {{order_number}} está listo. {{order_link}}'),
      ('online_order_shipped'::message_kind,   'en', '{{shop_name}}: order {{order_number}} shipped, tracking {{tracking_number}}.'),
      ('online_order_shipped'::message_kind,   'es', '{{shop_name}}: pedido {{order_number}} enviado, rastreo {{tracking_number}}.')
    ) AS v(k, l, b)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION seed_online_order_templates(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION seed_online_order_templates(UUID) TO service_role;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM tenants LOOP
    PERFORM seed_online_order_templates(r.id);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
