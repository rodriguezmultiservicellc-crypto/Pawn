-- 0143 — Pawn reminder texts say what to pay and link the ticket page
-- (Eddy, 2026-11-30): "don't just send the payoff amount — give them the
-- amount to bring it up to date; if it's one month tell them that month's
-- amount, if they are more than one month let them know. Add the customer
-- link so they can see their pawn and pay there."
--
-- New blanks (filled by loanMessageVars, src/lib/comms/loan-message-vars.ts):
--   {{amount_due}}   interest that brings the loan up to date
--   {{months_text}}  "1 month" / "2 months" — "1 mes" / "2 meses"
--   {{pawn_link}}    the customer's ticket page /p/<token> (pay there)
--   {{amount}}       is still the payoff (pick the item up today).
--
-- seed_loan_reminder_templates(tenant) writes the SMS + email text of the six
-- pawn reminders. It REPLACES a row only while the shop has never edited it
-- (updated_by IS NULL) — a shop's own wording is kept. Run for every tenant
-- now, and for every new tenant after the original defaults (0050).
-- WhatsApp rows are untouched: those need a Twilio-approved template.

CREATE OR REPLACE FUNCTION public.seed_loan_reminder_templates(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  nl CONSTANT TEXT := E'\n\n';
  keep_en CONSTANT TEXT := 'To keep it, pay {{amount_due}} ({{months_text}} of interest). To pick it up: {{amount}}.';
  keep_es CONSTANT TEXT := 'Para mantenerlo, pague {{amount_due}} ({{months_text}} de interés). Para recogerlo: {{amount}}.';
  late_en CONSTANT TEXT := 'To bring it up to date, pay {{amount_due}} ({{months_text}} of interest) before {{forfeit_date}}. To pick it up: {{amount}}.';
  late_es CONSTANT TEXT := 'Para ponerlo al día, pague {{amount_due}} ({{months_text}} de interés) antes del {{forfeit_date}}. Para recogerlo: {{amount}}.';
  link_en CONSTANT TEXT := 'See your ticket and pay online: {{pawn_link}}';
  link_es CONSTANT TEXT := 'Vea su boleto y pague en línea: {{pawn_link}}';
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _loan_tpl (
    kind TEXT, lang TEXT, sms TEXT, subj TEXT, body TEXT
  ) ON COMMIT DROP;
  TRUNCATE _loan_tpl;

  INSERT INTO _loan_tpl VALUES
  ('loan_maturity_t7','en',
   '{{shop_name}}: your pawn ticket {{ticket_number}} is due {{due_date}}. '||keep_en||' '||link_en,
   'Pawn ticket {{ticket_number}} is due {{due_date}}',
   'Hi {{customer_first_name}},'||nl||'Your pawn ticket {{ticket_number}} at {{shop_name}} is due on {{due_date}}.'||nl||keep_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_maturity_t7','es',
   '{{shop_name}}: su boleto de empeño {{ticket_number}} vence el {{due_date}}. '||keep_es||' '||link_es,
   'El boleto {{ticket_number}} vence el {{due_date}}',
   'Hola {{customer_first_name}},'||nl||'Su boleto de empeño {{ticket_number}} en {{shop_name}} vence el {{due_date}}.'||nl||keep_es||nl||link_es||nl||'— {{shop_name}}'),
  ('loan_maturity_t1','en',
   '{{shop_name}}: your pawn ticket {{ticket_number}} is due tomorrow ({{due_date}}). '||keep_en||' '||link_en,
   'Pawn ticket {{ticket_number}} is due tomorrow',
   'Hi {{customer_first_name}},'||nl||'Your pawn ticket {{ticket_number}} at {{shop_name}} is due tomorrow ({{due_date}}).'||nl||keep_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_maturity_t1','es',
   '{{shop_name}}: su boleto de empeño {{ticket_number}} vence mañana ({{due_date}}). '||keep_es||' '||link_es,
   'El boleto {{ticket_number}} vence mañana',
   'Hola {{customer_first_name}},'||nl||'Su boleto de empeño {{ticket_number}} en {{shop_name}} vence mañana ({{due_date}}).'||nl||keep_es||nl||link_es||nl||'— {{shop_name}}'),
  ('loan_due_today','en',
   '{{shop_name}}: your pawn ticket {{ticket_number}} is due today. '||keep_en||' '||link_en,
   'Pawn ticket {{ticket_number}} is due today',
   'Hi {{customer_first_name}},'||nl||'Your pawn ticket {{ticket_number}} at {{shop_name}} is due today.'||nl||keep_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_due_today','es',
   '{{shop_name}}: su boleto de empeño {{ticket_number}} vence hoy. '||keep_es||' '||link_es,
   'El boleto {{ticket_number}} vence hoy',
   'Hola {{customer_first_name}},'||nl||'Su boleto de empeño {{ticket_number}} en {{shop_name}} vence hoy.'||nl||keep_es||nl||link_es||nl||'— {{shop_name}}'),
  ('loan_overdue_t1','en',
   '{{shop_name}}: your pawn ticket {{ticket_number}} is past due. '||late_en||' '||link_en,
   'Pawn ticket {{ticket_number}} is past due',
   'Hi {{customer_first_name}},'||nl||'Your pawn ticket {{ticket_number}} at {{shop_name}} is past due (it was due {{due_date}}).'||nl||late_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_overdue_t1','es',
   '{{shop_name}}: su boleto de empeño {{ticket_number}} está vencido. '||late_es||' '||link_es,
   'El boleto {{ticket_number}} está vencido',
   'Hola {{customer_first_name}},'||nl||'Su boleto de empeño {{ticket_number}} en {{shop_name}} está vencido (vencía el {{due_date}}).'||nl||late_es||nl||link_es||nl||'— {{shop_name}}'),
  ('loan_overdue_t7','en',
   '{{shop_name}}: your pawn ticket {{ticket_number}} is {{days}} days past due. '||late_en||' '||link_en,
   'Reminder — pawn ticket {{ticket_number}} is past due',
   'Hi {{customer_first_name}},'||nl||'Your pawn ticket {{ticket_number}} at {{shop_name}} is {{days}} days past due.'||nl||late_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_overdue_t7','es',
   '{{shop_name}}: su boleto de empeño {{ticket_number}} tiene {{days}} días vencido. '||late_es||' '||link_es,
   'Recordatorio — el boleto {{ticket_number}} está vencido',
   'Hola {{customer_first_name}},'||nl||'Su boleto de empeño {{ticket_number}} en {{shop_name}} tiene {{days}} días vencido.'||nl||late_es||nl||link_es||nl||'— {{shop_name}}'),
  ('loan_final_notice','en',
   '{{shop_name}}: FINAL NOTICE — pawn ticket {{ticket_number}} will be forfeited on {{forfeit_date}}. '||late_en||' '||link_en,
   'Final notice — pawn ticket {{ticket_number}}',
   'Hi {{customer_first_name}},'||nl||'This is the final notice for pawn ticket {{ticket_number}} at {{shop_name}}. Unless it is brought up to date or picked up, your item will be forfeited on {{forfeit_date}}.'||nl||late_en||nl||link_en||nl||'— {{shop_name}}'),
  ('loan_final_notice','es',
   '{{shop_name}}: AVISO FINAL — el boleto de empeño {{ticket_number}} se perderá el {{forfeit_date}}. '||late_es||' '||link_es,
   'Aviso final — boleto {{ticket_number}}',
   'Hola {{customer_first_name}},'||nl||'Este es el aviso final del boleto de empeño {{ticket_number}} en {{shop_name}}. Si no lo pone al día o lo recoge, su artículo se perderá el {{forfeit_date}}.'||nl||late_es||nl||link_es||nl||'— {{shop_name}}');

  INSERT INTO message_templates (tenant_id, kind, language, channel, body, is_enabled)
  SELECT p_tenant_id, t.kind::message_kind, t.lang, 'sms', t.sms, TRUE FROM _loan_tpl t
  ON CONFLICT (tenant_id, kind, language, channel) DO UPDATE
    SET body = EXCLUDED.body
    WHERE message_templates.updated_by IS NULL AND message_templates.deleted_at IS NULL;

  INSERT INTO message_templates (tenant_id, kind, language, channel, subject, body, is_enabled)
  SELECT p_tenant_id, t.kind::message_kind, t.lang, 'email', t.subj, t.body, TRUE FROM _loan_tpl t
  ON CONFLICT (tenant_id, kind, language, channel) DO UPDATE
    SET subject = EXCLUDED.subject, body = EXCLUDED.body
    WHERE message_templates.updated_by IS NULL AND message_templates.deleted_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_loan_reminder_templates(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seed_loan_reminder_templates(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.tenant_after_insert_seed_templates()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM seed_default_message_templates(NEW.id);
  PERFORM seed_loan_reminder_templates(NEW.id);
  RETURN NEW;
END;
$$;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM tenants LOOP
    PERFORM seed_loan_reminder_templates(r.id);
  END LOOP;
END;
$$;
