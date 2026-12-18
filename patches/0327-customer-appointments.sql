-- 0327: Sales CRM calendar — appointments with customers (Eddy, 2026-12-19:
-- "each user sees their own calendar and manager or owner see calendar with
-- everyone"; reminders the day before; follow-ups shown too; "everyone" =
-- the permission clienteling.manage).
--
--   customer_appointments  one row per appointment: the customer, the person
--                          it is WITH (assigned_to), start / end, kind, notes,
--                          status scheduled | done | no_show | cancelled.
--                          RLS on, NO policy: the service role after
--                          'clienteling.use' + the store's switch (rule 68).
--                          Never deleted; once it is not scheduled it is
--                          frozen. The kind / status lists are
--                          src/lib/clienteling/appointments.ts AND the CHECKs.
--   settings.appointment_reminders   the store's switch for the day-before
--                          reminder (default on, Settings → Sales CRM).
--   appointment_reminder_claim()     the hourly job claims each appointment
--                          ONCE (reminder_claimed_at) before it sends: a
--                          reminder is never sent twice, never retried blind.
--
-- A merge moves appointments to the kept customer; deleting a customer
-- cancels their scheduled ones (reason 'customer deleted').

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS appointment_reminders BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS public.customer_appointments (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id                UUID NOT NULL REFERENCES public.tenants(id),
  customer_id              UUID NOT NULL REFERENCES public.customers(id),
  assigned_to              UUID NOT NULL REFERENCES auth.users(id),
  starts_at                TIMESTAMPTZ NOT NULL,
  ends_at                  TIMESTAMPTZ NOT NULL,
  kind                     TEXT NOT NULL DEFAULT 'consultation'
    CHECK (kind IN ('consultation', 'viewing', 'pickup', 'fitting', 'appraisal', 'repair', 'custom_design', 'other')),
  title                    TEXT CHECK (title IS NULL OR length(title) <= 120),
  notes                    TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  status                   TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'done', 'no_show', 'cancelled')),
  outcome                  TEXT CHECK (outcome IS NULL OR length(outcome) <= 500),
  closed_at                TIMESTAMPTZ,
  closed_by                UUID REFERENCES auth.users(id),
  created_by               UUID REFERENCES auth.users(id),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by               UUID REFERENCES auth.users(id),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  reminder_claimed_at      TIMESTAMPTZ,
  reminder_sent_at         TIMESTAMPTZ,
  -- 'sent:<channel>' | 'not_sent:<reason>'
  reminder_result          TEXT CHECK (reminder_result IS NULL OR length(reminder_result) <= 80),
  reminder_message_log_id  UUID,
  CONSTRAINT customer_appointments_time CHECK (ends_at > starts_at AND ends_at <= starts_at + interval '12 hours'),
  CONSTRAINT customer_appointments_closed CHECK ((status = 'scheduled') = (closed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_customer_appointments_when ON public.customer_appointments (tenant_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_customer_appointments_person ON public.customer_appointments (tenant_id, assigned_to, starts_at);
CREATE INDEX IF NOT EXISTS idx_customer_appointments_customer ON public.customer_appointments (customer_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_appointments_reminder
  ON public.customer_appointments (starts_at) WHERE status = 'scheduled' AND reminder_claimed_at IS NULL;
ALTER TABLE public.customer_appointments ENABLE ROW LEVEL SECURITY;

-- The rules every write keeps (the app checks first only to give words).
CREATE OR REPLACE FUNCTION public.customer_appointments_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'appointment_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.created_by, NEW.created_at) IS DISTINCT FROM (OLD.tenant_id, OLD.created_by, OLD.created_at) THEN
      RAISE EXCEPTION 'appointment_frozen' USING ERRCODE = 'P0001';
    END IF;
    -- Closed = frozen, but for the reminder bookkeeping and a merge's customer move.
    IF OLD.status <> 'scheduled' AND (
         (NEW.assigned_to, NEW.starts_at, NEW.ends_at, NEW.kind, NEW.title, NEW.notes, NEW.status, NEW.outcome, NEW.closed_at, NEW.closed_by)
         IS DISTINCT FROM
         (OLD.assigned_to, OLD.starts_at, OLD.ends_at, OLD.kind, OLD.title, OLD.notes, OLD.status, OLD.outcome, OLD.closed_at, OLD.closed_by)) THEN
      RAISE EXCEPTION 'appointment_closed' USING ERRCODE = 'P0001';
    END IF;
    -- A changed time is a new appointment for the reminder.
    IF NEW.starts_at IS DISTINCT FROM OLD.starts_at AND OLD.reminder_sent_at IS NULL THEN
      NEW.reminder_claimed_at := NULL;
    END IF;
    IF NEW.status <> 'scheduled' AND OLD.status = 'scheduled' THEN
      NEW.closed_at := now();
    END IF;
    NEW.updated_at := now();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers c WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id) THEN
    RAISE EXCEPTION 'appointment_wrong_customer' USING ERRCODE = 'P0001';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
     AND NOT public.clienteling_is_staff(NEW.tenant_id, NEW.assigned_to) THEN
    RAISE EXCEPTION 'appointment_not_staff' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'scheduled' OR NEW.reminder_claimed_at IS NOT NULL OR NEW.reminder_sent_at IS NOT NULL THEN
      RAISE EXCEPTION 'appointment_insert_shape' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM customers c WHERE c.id = NEW.customer_id AND (c.deleted_at IS NOT NULL OR c.merged_into_id IS NOT NULL)) THEN
      RAISE EXCEPTION 'appointment_wrong_customer' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_customer_appointments_guard ON public.customer_appointments;
CREATE TRIGGER trg_customer_appointments_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.customer_appointments
  FOR EACH ROW EXECUTE FUNCTION public.customer_appointments_guard();

-- Follow the customer: a merge moves the appointments, a delete cancels the scheduled ones.
CREATE OR REPLACE FUNCTION public.customer_appointments_follow_customer()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.merged_into_id IS NOT NULL AND OLD.merged_into_id IS DISTINCT FROM NEW.merged_into_id
     AND EXISTS (SELECT 1 FROM customers k WHERE k.id = NEW.merged_into_id AND k.tenant_id = NEW.tenant_id) THEN
    UPDATE customer_appointments SET customer_id = NEW.merged_into_id
     WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id;
  END IF;
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    UPDATE customer_appointments
       SET status = 'cancelled', outcome = 'customer deleted', closed_by = NEW.deleted_by
     WHERE customer_id = NEW.id AND tenant_id = NEW.tenant_id AND status = 'scheduled';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_customer_appointments_follow_customer ON public.customers;
CREATE TRIGGER trg_customer_appointments_follow_customer
  AFTER UPDATE OF merged_into_id, deleted_at ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customer_appointments_follow_customer();

-- The hourly reminder job: claim every scheduled appointment that starts
-- TOMORROW in its store's day, at a store with the CRM and reminders on,
-- not yet claimed. Claimed once: never sent twice.
CREATE OR REPLACE FUNCTION public.appointment_reminder_claim(p_limit INT DEFAULT 200)
RETURNS TABLE (o_id UUID, o_tenant_id UUID, o_customer_id UUID, o_assigned_to UUID, o_starts_at TIMESTAMPTZ, o_kind TEXT, o_timezone TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT a.id
      FROM customer_appointments a
      JOIN tenants t ON t.id = a.tenant_id
      JOIN settings s ON s.tenant_id = a.tenant_id
     WHERE a.status = 'scheduled'
       AND a.reminder_claimed_at IS NULL
       AND t.is_active AND t.deleted_at IS NULL AND t.has_clienteling
       AND s.appointment_reminders
       AND a.starts_at > now()
       AND (a.starts_at AT TIME ZONE t.timezone)::date = (now() AT TIME ZONE t.timezone)::date + 1
     ORDER BY a.starts_at
     LIMIT greatest(1, least(p_limit, 500))
     FOR UPDATE OF a SKIP LOCKED
  )
  UPDATE customer_appointments a
     SET reminder_claimed_at = now()
    FROM due, tenants t
   WHERE a.id = due.id AND t.id = a.tenant_id
  RETURNING a.id, a.tenant_id, a.customer_id, a.assigned_to, a.starts_at, a.kind, t.timezone;
END $$;

-- The reminder's result, once.
CREATE OR REPLACE FUNCTION public.appointment_reminder_done(p_id UUID, p_result TEXT, p_sent BOOLEAN, p_log UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE customer_appointments
     SET reminder_result = left(p_result, 80),
         reminder_sent_at = CASE WHEN p_sent THEN now() ELSE NULL END,
         reminder_message_log_id = p_log
   WHERE id = p_id AND reminder_claimed_at IS NOT NULL AND reminder_result IS NULL;
$$;

-- Templates: 'appointment_reminder' SMS / email / WhatsApp, EN + ES, every
-- store and every new one, editable in Settings → Communications. Variables:
-- {{shop_name}}, {{customer_first_name}}, {{appointment_date}},
-- {{appointment_time}}, {{staff_name}}.
CREATE OR REPLACE FUNCTION public.seed_appointment_reminder_templates(p_tenant_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  nl CONSTANT TEXT := E'\n\n';
BEGIN
  INSERT INTO message_templates (tenant_id, kind, language, channel, body, is_enabled) VALUES
    (p_tenant_id, 'appointment_reminder', 'en', 'sms',
     '{{shop_name}}: a reminder of your appointment tomorrow, {{appointment_date}} at {{appointment_time}}, with {{staff_name}}. Call us if you need to change it.', TRUE),
    (p_tenant_id, 'appointment_reminder', 'es', 'sms',
     '{{shop_name}}: le recordamos su cita mañana, {{appointment_date}} a las {{appointment_time}}, con {{staff_name}}. Llámenos si necesita cambiarla.', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, subject, body, is_enabled) VALUES
    (p_tenant_id, 'appointment_reminder', 'en', 'email',
     'Your appointment tomorrow at {{shop_name}}',
     'Hi {{customer_first_name}},'||nl||'This is a reminder of your appointment tomorrow, {{appointment_date}} at {{appointment_time}}, with {{staff_name}} at {{shop_name}}.'||nl||'If you need to change it, please call us.'||nl||'— {{shop_name}}', TRUE),
    (p_tenant_id, 'appointment_reminder', 'es', 'email',
     'Su cita de mañana en {{shop_name}}',
     'Hola {{customer_first_name}},'||nl||'Le recordamos su cita de mañana, {{appointment_date}} a las {{appointment_time}}, con {{staff_name}} en {{shop_name}}.'||nl||'Si necesita cambiarla, llámenos.'||nl||'— {{shop_name}}', TRUE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;

  INSERT INTO message_templates (tenant_id, kind, language, channel, body, whatsapp_content_sid, is_enabled) VALUES
    (p_tenant_id, 'appointment_reminder', 'en', 'whatsapp',
     '{{shop_name}}: a reminder of your appointment tomorrow, {{appointment_date}} at {{appointment_time}}, with {{staff_name}}.', NULL, FALSE),
    (p_tenant_id, 'appointment_reminder', 'es', 'whatsapp',
     '{{shop_name}}: le recordamos su cita mañana, {{appointment_date}} a las {{appointment_time}}, con {{staff_name}}.', NULL, FALSE)
  ON CONFLICT (tenant_id, kind, language, channel) DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.tenant_after_insert_seed_appointment_reminder()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM seed_appointment_reminder_templates(NEW.id);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tenant_after_insert_seed_appointment_reminder ON public.tenants;
CREATE TRIGGER trg_tenant_after_insert_seed_appointment_reminder
  AFTER INSERT ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.tenant_after_insert_seed_appointment_reminder();

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT id FROM tenants LOOP
    PERFORM seed_appointment_reminder_templates(r.id);
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.customer_appointments_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_appointments_follow_customer() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.appointment_reminder_claim(INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.appointment_reminder_done(UUID, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seed_appointment_reminder_templates(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tenant_after_insert_seed_appointment_reminder() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.appointment_reminder_claim(INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.appointment_reminder_done(UUID, TEXT, BOOLEAN, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.seed_appointment_reminder_templates(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
