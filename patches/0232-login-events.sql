-- 0232 — Login history (Eddy, 2026-12-10: "this too", Luna Azul's
-- /admin/login-history, built again here — rule 17).
--
-- A sign-in is a row in auth.sessions (rule 63). Every way of signing in —
-- password, username, sign-in link, Switch clerk — creates one, so the
-- history is written by the DATABASE when that row is created, never by each
-- sign-in screen:
--   * AFTER INSERT on auth.sessions → a login_events row (who, when, IP,
--     device as the auth server saw it).
--   * AFTER DELETE on auth.sessions → that row gets ended_at + why: the
--     reason sessions_end noted in session_ends (other_device / everywhere /
--     by_owner / deactivated), else 'signed_out'.
-- Both triggers turn ANY error into a warning: they must never block a
-- sign-in or a sign-out. A token refresh is not a new sign-in (no new row).
--
-- RLS on, NO policy: read only by the superadmin's Admin > Login history,
-- with the service role after requireSuperAdmin(). Kept as history; no
-- delete path. Today's open sign-ins are copied in once so the page is not
-- empty (their start time is the session's).

CREATE TABLE IF NOT EXISTS public.login_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL,
  session_id   UUID NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip           TEXT,
  user_agent   TEXT,
  ended_at     TIMESTAMPTZ,
  ended_reason TEXT CHECK (ended_reason IN ('signed_out', 'other_device', 'everywhere', 'by_owner', 'deactivated')),
  CHECK ((ended_at IS NULL) = (ended_reason IS NULL))
);
CREATE INDEX IF NOT EXISTS login_events_created_idx ON public.login_events (created_at DESC);
CREATE INDEX IF NOT EXISTS login_events_user_idx ON public.login_events (user_id, created_at DESC);
ALTER TABLE public.login_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.login_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.login_events_on_sign_in()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    INSERT INTO public.login_events (user_id, session_id, created_at, ip, user_agent)
    VALUES (NEW.user_id, NEW.id, COALESCE(NEW.created_at, now()), host(NEW.ip), left(NEW.user_agent, 400))
    ON CONFLICT (session_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    -- Never block a sign-in.
    RAISE WARNING 'login_events_on_sign_in: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.login_events_on_sign_out()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    UPDATE public.login_events le
       SET ended_at = now(),
           ended_reason = COALESCE(
             (SELECT se.reason FROM public.session_ends se
               WHERE se.session_id = OLD.id ORDER BY se.created_at DESC LIMIT 1),
             'signed_out')
     WHERE le.session_id = OLD.id AND le.ended_at IS NULL;
  EXCEPTION WHEN OTHERS THEN
    -- Never block a sign-out.
    RAISE WARNING 'login_events_on_sign_out: %', SQLERRM;
  END;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS login_events_on_sign_in ON auth.sessions;
CREATE TRIGGER login_events_on_sign_in
  AFTER INSERT ON auth.sessions
  FOR EACH ROW EXECUTE FUNCTION public.login_events_on_sign_in();

DROP TRIGGER IF EXISTS login_events_on_sign_out ON auth.sessions;
CREATE TRIGGER login_events_on_sign_out
  AFTER DELETE ON auth.sessions
  FOR EACH ROW EXECUTE FUNCTION public.login_events_on_sign_out();

REVOKE ALL ON FUNCTION public.login_events_on_sign_in() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.login_events_on_sign_out() FROM PUBLIC, anon, authenticated;

-- The sign-ins open right now.
INSERT INTO public.login_events (user_id, session_id, created_at, ip, user_agent)
SELECT s.user_id, s.id, s.created_at, host(s.ip), left(s.user_agent, 400)
  FROM auth.sessions s
ON CONFLICT (session_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
