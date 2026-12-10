-- 0225 — Sign out everywhere + one device per person (Eddy, 2026-12-10,
-- modeled on Luna Azul's single-device sign-in).
--
-- A sign-in is a row in auth.sessions (its refresh tokens cascade from it).
-- Deleting the row ends that sign-in at once: the auth server refuses its
-- access token ("session missing") and its refresh token is gone — checked
-- 2026-12-10 against this project before this patch was written.
--
--   settings.one_device_sign_in   the shop's switch (Team, owner): a person
--                                 working here is signed in on ONE device;
--                                 a new sign-in ends the others.
--   user_tenants.several_devices  the person's exception at this shop.
--   session_ends                  why a sign-in was ended (the device that
--                                 was signed out reads it to say why).
--
-- Everything is a function for the service role, called after the app's
-- own check. The trigger on auth.sessions NEVER blocks a sign-in: any error
-- inside it is turned into a warning.

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS one_device_sign_in BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.user_tenants
  ADD COLUMN IF NOT EXISTS several_devices BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.session_ends (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL,
  session_id  UUID NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('other_device', 'everywhere', 'by_owner', 'deactivated')),
  by_user_id  UUID,
  tenant_id   UUID REFERENCES public.tenants(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS session_ends_session_idx ON public.session_ends (session_id);
CREATE INDEX IF NOT EXISTS session_ends_user_idx ON public.session_ends (user_id, created_at DESC);
ALTER TABLE public.session_ends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_ends FROM PUBLIC, anon, authenticated;

-- End a person's sign-ins (all, or all but p_keep), noting why.
DROP FUNCTION IF EXISTS public.sessions_end(UUID, UUID, TEXT, UUID, UUID);
CREATE OR REPLACE FUNCTION public.sessions_end(
  p_user UUID, p_reason TEXT, p_keep UUID DEFAULT NULL, p_by UUID DEFAULT NULL, p_tenant UUID DEFAULT NULL
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_n INTEGER;
BEGIN
  IF p_user IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.session_ends (user_id, session_id, reason, by_user_id, tenant_id)
  SELECT s.user_id, s.id, p_reason, p_by, p_tenant
    FROM auth.sessions s
   WHERE s.user_id = p_user AND (p_keep IS NULL OR s.id <> p_keep);
  DELETE FROM auth.sessions s
   WHERE s.user_id = p_user AND (p_keep IS NULL OR s.id <> p_keep);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- A person's open sign-ins, newest activity first.
CREATE OR REPLACE FUNCTION public.sessions_list(p_user UUID)
RETURNS TABLE (id UUID, signed_in_at TIMESTAMPTZ, last_active_at TIMESTAMPTZ, user_agent TEXT, ip TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT s.id,
         s.created_at,
         GREATEST(s.created_at, s.updated_at, (s.refreshed_at AT TIME ZONE 'UTC')),
         s.user_agent,
         host(s.ip)
    FROM auth.sessions s
   WHERE s.user_id = p_user
     AND (s.not_after IS NULL OR s.not_after > now())
   ORDER BY 3 DESC NULLS LAST
$$;

-- Is this sign-in still open? 'alive', else why it ended, else 'gone'.
CREATE OR REPLACE FUNCTION public.session_status(p_session UUID)
RETURNS TEXT
LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id = p_session) THEN 'alive'
    ELSE COALESCE(
      (SELECT e.reason FROM public.session_ends e WHERE e.session_id = p_session ORDER BY e.created_at DESC LIMIT 1),
      'gone')
  END
$$;

-- One device for this person? Never the superadmin; yes when an active
-- staff membership of theirs is at a live shop with the switch on and no
-- exception for them there.
CREATE OR REPLACE FUNCTION public.one_device_applies(p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = '' STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user AND p.role = 'superadmin')
     AND EXISTS (
       SELECT 1
         FROM public.user_tenants ut
         JOIN public.tenants t ON t.id = ut.tenant_id
         JOIN public.settings st ON st.tenant_id = ut.tenant_id
        WHERE ut.user_id = p_user
          AND ut.is_active
          AND ut.role <> 'client'
          AND NOT ut.several_devices
          AND t.is_active AND t.deleted_at IS NULL
          AND st.one_device_sign_in
     )
$$;

-- A new sign-in ends the person's others when one device applies.
CREATE OR REPLACE FUNCTION public.sessions_one_device()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    IF public.one_device_applies(NEW.user_id) THEN
      PERFORM public.sessions_end(NEW.user_id, 'other_device', NEW.id, NEW.user_id, NULL);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Never block a sign-in.
    RAISE WARNING 'sessions_one_device: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS sessions_one_device ON auth.sessions;
CREATE TRIGGER sessions_one_device
  AFTER INSERT ON auth.sessions
  FOR EACH ROW EXECUTE FUNCTION public.sessions_one_device();

REVOKE ALL ON FUNCTION public.sessions_end(UUID, TEXT, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sessions_list(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.session_status(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.one_device_applies(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sessions_one_device() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sessions_end(UUID, TEXT, UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.sessions_list(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.session_status(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.one_device_applies(UUID) TO service_role;
