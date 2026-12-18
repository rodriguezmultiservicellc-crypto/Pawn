-- 0330: the time clock (Eddy, 2026-12-18 brainstorm #6b; his answers
-- 2026-12-19): clock in / out on a Time clock screen with the counter PIN (or
-- as the person signed in); a break = clock out, then back in; weekly hours
-- with overtime over 40 shown (display only, no payroll); a forgotten
-- clock-out is FLAGGED for a manager, never closed by itself; the store picks
-- the day its week starts (Monday by default).
--
--   time_shifts         one row per shift: who, clock_in_at, clock_out_at
--                       (NULL = still clocked in), how each end was made
--                       (pin | self | manager). One open shift per person per
--                       store. Never deleted: a wrong shift is VOIDED with a
--                       reason.
--   time_shift_changes  append-only: every manager fix (old / new / reason /
--                       who) — a missed punch, a wrong time, a void.
--   settings.timeclock_week_start   0 = Sunday … 6 = Saturday (default 1).
--
-- Written ONLY by timeclock_punch / timeclock_fix / timeclock_void (flag
-- app.timeclock_write). RLS on, NO policy: the service role after the check
-- (team.timeclock_manage for fixes and everyone's hours; a person sees their
-- own).

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS timeclock_week_start SMALLINT NOT NULL DEFAULT 1
    CHECK (timeclock_week_start BETWEEN 0 AND 6);

CREATE TABLE IF NOT EXISTS public.time_shifts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  user_id       UUID NOT NULL REFERENCES auth.users(id),
  clock_in_at   TIMESTAMPTZ NOT NULL,
  clock_out_at  TIMESTAMPTZ,
  in_method     TEXT NOT NULL CHECK (in_method IN ('pin', 'self', 'manager')),
  out_method    TEXT CHECK (out_method IN ('pin', 'self', 'manager')),
  in_by         UUID REFERENCES auth.users(id),
  out_by        UUID REFERENCES auth.users(id),
  voided_at     TIMESTAMPTZ,
  voided_by     UUID REFERENCES auth.users(id),
  void_reason   TEXT CHECK (void_reason IS NULL OR length(void_reason) BETWEEN 1 AND 500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT time_shifts_out_after_in CHECK (clock_out_at IS NULL OR clock_out_at > clock_in_at),
  CONSTRAINT time_shifts_max_length CHECK (clock_out_at IS NULL OR clock_out_at <= clock_in_at + interval '24 hours'),
  CONSTRAINT time_shifts_out_shape CHECK ((clock_out_at IS NULL) = (out_method IS NULL)),
  CONSTRAINT time_shifts_void_shape CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_time_shifts_open
  ON public.time_shifts (tenant_id, user_id) WHERE clock_out_at IS NULL AND voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_time_shifts_when ON public.time_shifts (tenant_id, clock_in_at);
CREATE INDEX IF NOT EXISTS idx_time_shifts_person ON public.time_shifts (tenant_id, user_id, clock_in_at);
ALTER TABLE public.time_shifts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.time_shift_changes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id),
  shift_id    UUID NOT NULL REFERENCES public.time_shifts(id),
  kind        TEXT NOT NULL CHECK (kind IN ('added', 'changed', 'closed', 'voided')),
  old_values  JSONB,
  new_values  JSONB,
  reason      TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  changed_by  UUID REFERENCES auth.users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_time_shift_changes_shift ON public.time_shift_changes (shift_id, created_at);
ALTER TABLE public.time_shift_changes ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.time_shifts_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'timeclock_no_delete' USING ERRCODE = 'P0001'; END IF;
  IF current_setting('app.timeclock_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'timeclock_guarded' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.tenant_id, NEW.user_id, NEW.created_at) IS DISTINCT FROM (OLD.tenant_id, OLD.user_id, OLD.created_at) THEN
      RAISE EXCEPTION 'timeclock_frozen' USING ERRCODE = 'P0001';
    END IF;
    IF OLD.voided_at IS NOT NULL THEN RAISE EXCEPTION 'timeclock_voided' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_time_shifts_guard ON public.time_shifts;
CREATE TRIGGER trg_time_shifts_guard BEFORE INSERT OR UPDATE OR DELETE ON public.time_shifts
  FOR EACH ROW EXECUTE FUNCTION public.time_shifts_guard();

CREATE OR REPLACE FUNCTION public.time_shift_changes_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'timeclock_append_only' USING ERRCODE = 'P0001'; END IF;
  IF current_setting('app.timeclock_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'timeclock_guarded' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_time_shift_changes_guard ON public.time_shift_changes;
CREATE TRIGGER trg_time_shift_changes_guard BEFORE INSERT OR UPDATE OR DELETE ON public.time_shift_changes
  FOR EACH ROW EXECUTE FUNCTION public.time_shift_changes_guard();

-- Who may be on the clock here: an active staff member (not a portal
-- customer, not a phone locked to quick intake).
CREATE OR REPLACE FUNCTION public.timeclock_is_staff(p_tenant UUID, p_user UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM user_tenants ut
                  WHERE ut.tenant_id = p_tenant AND ut.user_id = p_user AND ut.is_active
                    AND ut.role::text <> 'client' AND NOT ut.quick_intake_only)
$$;

-- A shift overlapping another live shift of the same person.
CREATE OR REPLACE FUNCTION public.timeclock_overlaps(p_tenant UUID, p_user UUID, p_in TIMESTAMPTZ, p_out TIMESTAMPTZ, p_skip UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM time_shifts s
                  WHERE s.tenant_id = p_tenant AND s.user_id = p_user AND s.voided_at IS NULL
                    AND (p_skip IS NULL OR s.id <> p_skip)
                    AND s.clock_in_at < coalesce(p_out, 'infinity'::timestamptz)
                    AND coalesce(s.clock_out_at, 'infinity'::timestamptz) > p_in)
$$;

-- Clock in or out (whichever the person is not): returns { action, shift_id, at }.
CREATE OR REPLACE FUNCTION public.timeclock_punch(p_tenant UUID, p_user UUID, p_method TEXT, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s time_shifts%ROWTYPE;
  v_id UUID;
  -- The real clock, not the transaction's start.
  v_now TIMESTAMPTZ := clock_timestamp();
  v_open BOOLEAN;
  v_last TIMESTAMPTZ;
BEGIN
  IF p_method NOT IN ('pin', 'self') THEN RAISE EXCEPTION 'timeclock_method' USING ERRCODE = 'P0001'; END IF;
  IF NOT timeclock_is_staff(p_tenant, p_user) THEN RAISE EXCEPTION 'timeclock_not_staff' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('timeclock:' || p_tenant::text || ':' || p_user::text, 0));
  SELECT * INTO s FROM time_shifts
   WHERE tenant_id = p_tenant AND user_id = p_user AND clock_out_at IS NULL AND voided_at IS NULL
   FOR UPDATE;
  -- FOUND is reset by the PERFORM below: keep it first.
  v_open := FOUND;
  -- A double tap: a second punch within 15 seconds of the last one is refused.
  SELECT max(greatest(clock_in_at, coalesce(clock_out_at, clock_in_at))) INTO v_last
    FROM time_shifts WHERE tenant_id = p_tenant AND user_id = p_user AND voided_at IS NULL
     AND clock_in_at > v_now - interval '1 day';
  IF v_last IS NOT NULL AND v_now < v_last + interval '15 seconds' THEN
    RAISE EXCEPTION 'timeclock_too_soon' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.timeclock_write', 'on', true);
  IF v_open THEN
    IF v_now > s.clock_in_at + interval '24 hours' THEN
      PERFORM set_config('app.timeclock_write', 'off', true);
      -- A forgotten clock-out: a manager closes it (with a reason) first.
      RAISE EXCEPTION 'timeclock_open_too_long' USING ERRCODE = 'P0001';
    END IF;
    UPDATE time_shifts SET clock_out_at = v_now, out_method = p_method, out_by = p_actor WHERE id = s.id;
    PERFORM set_config('app.timeclock_write', 'off', true);
    RETURN jsonb_build_object('action', 'out', 'shift_id', s.id, 'at', v_now, 'clock_in_at', s.clock_in_at);
  END IF;
  INSERT INTO time_shifts (tenant_id, user_id, clock_in_at, in_method, in_by)
  VALUES (p_tenant, p_user, v_now, p_method, p_actor) RETURNING id INTO v_id;
  PERFORM set_config('app.timeclock_write', 'off', true);
  RETURN jsonb_build_object('action', 'in', 'shift_id', v_id, 'at', v_now);
END $$;

-- A manager's fix: add a missed shift (p_shift NULL), or change a shift's
-- times (closing a forgotten one). Always with a reason; never overlapping
-- another shift of the person.
CREATE OR REPLACE FUNCTION public.timeclock_fix(
  p_tenant UUID, p_actor UUID, p_shift UUID, p_user UUID, p_in TIMESTAMPTZ, p_out TIMESTAMPTZ, p_reason TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s time_shifts%ROWTYPE;
  v_id UUID;
  v_reason TEXT := left(btrim(coalesce(p_reason, '')), 500);
BEGIN
  IF v_reason = '' THEN RAISE EXCEPTION 'timeclock_reason' USING ERRCODE = 'P0001'; END IF;
  IF p_in IS NULL OR p_in > clock_timestamp() OR (p_out IS NOT NULL AND (p_out <= p_in OR p_out > clock_timestamp() OR p_out > p_in + interval '24 hours')) THEN
    RAISE EXCEPTION 'timeclock_bad_times' USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.timeclock_write', 'on', true);
  IF p_shift IS NULL THEN
    IF p_out IS NULL THEN RAISE EXCEPTION 'timeclock_bad_times' USING ERRCODE = 'P0001'; END IF;
    IF NOT timeclock_is_staff(p_tenant, p_user) THEN RAISE EXCEPTION 'timeclock_not_staff' USING ERRCODE = 'P0001'; END IF;
    IF timeclock_overlaps(p_tenant, p_user, p_in, p_out, NULL) THEN RAISE EXCEPTION 'timeclock_overlap' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO time_shifts (tenant_id, user_id, clock_in_at, clock_out_at, in_method, out_method, in_by, out_by)
    VALUES (p_tenant, p_user, p_in, p_out, 'manager', 'manager', p_actor, p_actor) RETURNING id INTO v_id;
    INSERT INTO time_shift_changes (tenant_id, shift_id, kind, new_values, reason, changed_by)
    VALUES (p_tenant, v_id, 'added', jsonb_build_object('clock_in_at', p_in, 'clock_out_at', p_out), v_reason, p_actor);
  ELSE
    SELECT * INTO s FROM time_shifts WHERE id = p_shift AND tenant_id = p_tenant FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'timeclock_not_found' USING ERRCODE = 'P0001'; END IF;
    IF s.voided_at IS NOT NULL THEN RAISE EXCEPTION 'timeclock_voided' USING ERRCODE = 'P0001'; END IF;
    IF timeclock_overlaps(p_tenant, s.user_id, p_in, p_out, s.id) THEN RAISE EXCEPTION 'timeclock_overlap' USING ERRCODE = 'P0001'; END IF;
    UPDATE time_shifts
       SET clock_in_at = p_in,
           in_method = CASE WHEN p_in IS DISTINCT FROM s.clock_in_at THEN 'manager' ELSE in_method END,
           in_by = CASE WHEN p_in IS DISTINCT FROM s.clock_in_at THEN p_actor ELSE in_by END,
           clock_out_at = p_out,
           out_method = CASE WHEN p_out IS NULL THEN NULL WHEN p_out IS DISTINCT FROM s.clock_out_at THEN 'manager' ELSE out_method END,
           out_by = CASE WHEN p_out IS NULL THEN NULL WHEN p_out IS DISTINCT FROM s.clock_out_at THEN p_actor ELSE out_by END
     WHERE id = s.id;
    INSERT INTO time_shift_changes (tenant_id, shift_id, kind, old_values, new_values, reason, changed_by)
    VALUES (p_tenant, s.id, CASE WHEN s.clock_out_at IS NULL AND p_out IS NOT NULL THEN 'closed' ELSE 'changed' END,
            jsonb_build_object('clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at),
            jsonb_build_object('clock_in_at', p_in, 'clock_out_at', p_out), v_reason, p_actor);
    v_id := s.id;
  END IF;
  PERFORM set_config('app.timeclock_write', 'off', true);
  RETURN v_id;
END $$;

-- A shift that should not be there (clocked in by mistake): voided, kept.
CREATE OR REPLACE FUNCTION public.timeclock_void(p_tenant UUID, p_actor UUID, p_shift UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s time_shifts%ROWTYPE;
  v_reason TEXT := left(btrim(coalesce(p_reason, '')), 500);
BEGIN
  IF v_reason = '' THEN RAISE EXCEPTION 'timeclock_reason' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM time_shifts WHERE id = p_shift AND tenant_id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'timeclock_not_found' USING ERRCODE = 'P0001'; END IF;
  IF s.voided_at IS NOT NULL THEN RAISE EXCEPTION 'timeclock_voided' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.timeclock_write', 'on', true);
  UPDATE time_shifts SET voided_at = now(), voided_by = p_actor, void_reason = v_reason WHERE id = s.id;
  INSERT INTO time_shift_changes (tenant_id, shift_id, kind, old_values, reason, changed_by)
  VALUES (p_tenant, s.id, 'voided', jsonb_build_object('clock_in_at', s.clock_in_at, 'clock_out_at', s.clock_out_at), v_reason, p_actor);
  PERFORM set_config('app.timeclock_write', 'off', true);
END $$;

REVOKE ALL ON FUNCTION public.time_shifts_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.time_shift_changes_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.timeclock_is_staff(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.timeclock_overlaps(UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.timeclock_punch(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.timeclock_fix(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.timeclock_void(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.timeclock_punch(UUID, UUID, TEXT, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.timeclock_fix(UUID, UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.timeclock_void(UUID, UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
