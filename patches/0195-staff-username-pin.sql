-- 0195 — Sign in with a username, and switch the clerk on a counter
-- computer with a PIN (Eddy, 2026-12-04: "can we have users use their
-- password or a username only" → both).
--
-- 1. profiles.username — a GLOBAL sign-in name (the sign-in page knows no
--    shop), lowercase, 3-30 of a-z 0-9 . _ -, starting with a letter or a
--    digit. Unique. The sign-in box takes the username OR the email; the
--    server looks the email up and signs in with the password
--    (src/lib/auth/staff-logins-server.ts). A person with no email gets an
--    account whose email is <uuid>@staff.solpawn.invalid (never mailed, the
--    .invalid TLD cannot exist); the owner sets that person's password.
--
-- 2. staff_pins — one PIN per person PER SHOP, bcrypt (pgcrypto). The PIN
--    alone says who you are, so two people of one shop never share one
--    (staff_pin_set refuses it). RLS on with NO policy: no client ever reads
--    a hash (a 4-8 digit PIN is trivially found from its hash).
--    staff_pin_attempts — every try, append-only, RLS on with NO policy.
--
-- 3. settings.counter_pin_enabled — the shop's switch (owner / chain_admin,
--    Team page), off by default. Off = staff_pin_match answers 'off'.
--
-- staff_pin_match is only reached from a browser ALREADY signed in as staff
-- of that shop (switchClerkAction): it is a way to change who is at the
-- counter, never a way in from outside. 5 wrong PINs in 10 minutes lock the
-- shop's PIN switch for the rest of those 10 minutes.
--
-- Functions are service-role only (rule 53: REVOKE from PUBLIC, anon,
-- authenticated BY NAME).

-- ── 1. Username ─────────────────────────────────────────────────────────────
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_username_format;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_format
  CHECK (username IS NULL OR username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_key
  ON public.profiles (username) WHERE username IS NOT NULL;

-- ── 2. PINs ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.staff_pins (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pin_hash  text NOT NULL,
  set_at    timestamptz NOT NULL DEFAULT now(),
  set_by    uuid,
  PRIMARY KEY (tenant_id, user_id)
);
ALTER TABLE public.staff_pins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_pins FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.staff_pin_attempts (
  id              bigserial PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  device_user_id  uuid,
  matched_user_id uuid,
  ok              boolean NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_pin_attempts_tenant_at
  ON public.staff_pin_attempts (tenant_id, at DESC);
ALTER TABLE public.staff_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_pin_attempts FROM PUBLIC, anon, authenticated;

-- ── 3. The shop's switch ────────────────────────────────────────────────────
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS counter_pin_enabled boolean NOT NULL DEFAULT false;

-- Set (or change) a person's PIN at a shop.
-- 'ok' | 'bad_format' | 'not_member' | 'taken'
CREATE OR REPLACE FUNCTION public.staff_pin_set(
  p_tenant uuid, p_user uuid, p_pin text, p_actor uuid
) RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4,8}$' THEN
    RETURN 'bad_format';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_tenants ut
     WHERE ut.tenant_id = p_tenant AND ut.user_id = p_user
       AND ut.is_active AND ut.role <> 'client'
  ) THEN
    RETURN 'not_member';
  END IF;
  -- The PIN alone names the person: never two alike in one shop.
  IF EXISTS (
    SELECT 1 FROM staff_pins sp
     WHERE sp.tenant_id = p_tenant AND sp.user_id <> p_user
       AND sp.pin_hash = crypt(p_pin, sp.pin_hash)
  ) THEN
    RETURN 'taken';
  END IF;
  INSERT INTO staff_pins (tenant_id, user_id, pin_hash, set_at, set_by)
  VALUES (p_tenant, p_user, crypt(p_pin, gen_salt('bf', 8)), now(), p_actor)
  ON CONFLICT (tenant_id, user_id)
  DO UPDATE SET pin_hash = EXCLUDED.pin_hash, set_at = now(), set_by = p_actor;
  RETURN 'ok';
END;
$$;

-- Who does this PIN belong to at this shop? Logs the try.
-- { status: 'ok' | 'wrong' | 'locked' | 'off', user_id }
CREATE OR REPLACE FUNCTION public.staff_pin_match(
  p_tenant uuid, p_pin text, p_device_user uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user uuid;
BEGIN
  IF NOT COALESCE((SELECT s.counter_pin_enabled FROM settings s WHERE s.tenant_id = p_tenant), false) THEN
    RETURN jsonb_build_object('status', 'off');
  END IF;
  IF (SELECT count(*) FROM staff_pin_attempts a
       WHERE a.tenant_id = p_tenant AND NOT a.ok
         AND a.at > now() - interval '10 minutes') >= 5 THEN
    RETURN jsonb_build_object('status', 'locked');
  END IF;
  IF p_pin IS NOT NULL AND p_pin ~ '^[0-9]{4,8}$' THEN
    SELECT sp.user_id INTO v_user
      FROM staff_pins sp
      JOIN user_tenants ut ON ut.tenant_id = sp.tenant_id AND ut.user_id = sp.user_id
     WHERE sp.tenant_id = p_tenant AND ut.is_active AND ut.role <> 'client'
       AND sp.pin_hash = crypt(p_pin, sp.pin_hash)
     LIMIT 1;
  END IF;
  INSERT INTO staff_pin_attempts (tenant_id, device_user_id, matched_user_id, ok)
  VALUES (p_tenant, p_device_user, v_user, v_user IS NOT NULL);
  IF v_user IS NULL THEN
    RETURN jsonb_build_object('status', 'wrong');
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'user_id', v_user);
END;
$$;

REVOKE ALL ON FUNCTION public.staff_pin_set(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_pin_match(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.staff_pin_set(uuid, uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_pin_match(uuid, text, uuid) TO service_role;
GRANT ALL ON public.staff_pins, public.staff_pin_attempts TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.staff_pin_attempts_id_seq TO service_role;
