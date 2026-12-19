-- 0335: social posting S1 — a store connects its own Instagram account
-- (Eddy, 2026-12-19; plan docs/superpowers/plans/2026-12-19-social-posting.md).
--
--   tenants.has_social_posting   the switch (Admin > Tenants > Modules), off.
--   social_channels              a store's account at one network. kind
--                                'instagram' now, 'facebook_page' later (S5).
--                                tenant_id NULL is kept for Sol's own pages
--                                (S4). The access token is ONLY in Vault
--                                (kind social_token:<channel id>).
--
-- status:  pending          the owner came back from Meta having shared
--                           several accounts; they pick one (pending_accounts)
--          connected        ready
--          needs_reconnect  Meta refused the token (the daily check)
--          disconnected     the owner disconnected it; frozen from then on
--
-- RLS on, NO policy (rule 1 untouched): read and written with the service
-- role after the owner check (src/lib/social/channels-server.ts). Additive
-- only: nothing running today reads these.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS has_social_posting BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.social_channels (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID REFERENCES public.tenants(id),
  kind             TEXT NOT NULL CHECK (kind IN ('instagram', 'facebook_page')),
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'connected', 'needs_reconnect', 'disconnected')),
  -- The account at the network: its id there, its @username, its picture.
  account_ref      TEXT CHECK (account_ref IS NULL OR length(account_ref) BETWEEN 1 AND 64),
  account_name     TEXT CHECK (account_name IS NULL OR length(account_name) <= 120),
  picture_url      TEXT CHECK (picture_url IS NULL OR length(picture_url) <= 2000),
  -- While pending: [ { id, username } ] the owner may pick from.
  pending_accounts JSONB,
  -- The store's own switch for this destination (S2 / S5): connected but off.
  posting_on       BOOLEAN NOT NULL DEFAULT TRUE,
  token_expires_at TIMESTAMPTZ,
  status_reason    TEXT CHECK (status_reason IS NULL OR length(status_reason) <= 200),
  checked_at       TIMESTAMPTZ,
  connected_by     UUID REFERENCES auth.users(id),
  connected_at     TIMESTAMPTZ,
  disconnected_by  UUID REFERENCES auth.users(id),
  disconnected_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT social_channels_shape CHECK (
    (status NOT IN ('connected', 'needs_reconnect') OR (account_ref IS NOT NULL AND connected_at IS NOT NULL))
    AND ((status = 'disconnected') = (disconnected_at IS NOT NULL))
    AND (status = 'pending' OR pending_accounts IS NULL)
  )
);
-- One live account per store and network (v1), and an account is one store's.
CREATE UNIQUE INDEX IF NOT EXISTS uq_social_channels_store_kind
  ON public.social_channels (tenant_id, kind) WHERE status <> 'disconnected' AND tenant_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_social_channels_account
  ON public.social_channels (kind, account_ref) WHERE status IN ('connected', 'needs_reconnect');
CREATE INDEX IF NOT EXISTS idx_social_channels_live
  ON public.social_channels (status) WHERE status IN ('connected', 'needs_reconnect');
ALTER TABLE public.social_channels ENABLE ROW LEVEL SECURITY;

-- Never deleted; whose it is and which network never change; a disconnected
-- row is history (a new connection is a new row).
CREATE OR REPLACE FUNCTION public.social_channels_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'social_channel_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.tenant_id, NEW.kind, NEW.created_at) IS DISTINCT FROM (OLD.tenant_id, OLD.kind, OLD.created_at) THEN
    RAISE EXCEPTION 'social_channel_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.status = 'disconnected' THEN
    RAISE EXCEPTION 'social_channel_disconnected' USING ERRCODE = 'P0001';
  END IF;
  -- The account is fixed once connected (another account = disconnect, connect).
  IF OLD.status IN ('connected', 'needs_reconnect') AND NEW.account_ref IS DISTINCT FROM OLD.account_ref THEN
    RAISE EXCEPTION 'social_channel_append_only' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_social_channels_guard ON public.social_channels;
CREATE TRIGGER trg_social_channels_guard
  BEFORE UPDATE OR DELETE ON public.social_channels
  FOR EACH ROW EXECUTE FUNCTION public.social_channels_guard();
REVOKE ALL ON FUNCTION public.social_channels_guard() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
