-- 0337: social posting S4 — Sol's OWN Instagram, posted from the Admin console
-- (Eddy, 2026-12-19: "there is no admin posting on instagram … there is no
-- inventory in admin just posts"; plan docs/superpowers/plans/2026-12-19-social-posting.md).
--
-- An Admin post is photos + a caption, sent now or at a time the superadmin
-- picks. No store, no piece of inventory. It uses the SAME queue and the SAME
-- publish job as a store's posts (0336): one way to publish, never a second.
--
--   platform_secrets     Sol's own secrets in Vault (tenant_secrets is per
--                        store). The token of each of Sol's accounts:
--                        kind social_token:<channel id>.
--   social_channels      tenant_id NULL = Sol's own account. Several may be
--                        connected; an account still belongs to ONE owner
--                        (uq_social_channels_account, from 0335).
--   social_posts         tenant_id + inventory_item_id may be NULL — both or
--                        neither (a store's post is always a piece; Sol's
--                        never is). scheduled_for = when it should go out
--                        (NULL = at once); client_key = the composer's own
--                        id for one press of Post (a second press = the same
--                        post, never two).
--   storage 'platform-social'   private bucket for the photos (platform/<uuid>.jpg),
--                        service role only (no policy).
--
-- Backward compatible with the code running today (memory: patch before
-- deploy): columns only get LOOSER, the replaced functions keep their
-- signatures and answer the same for a store, everything else is new.
-- No RLS policy is touched (rule 1); the new table has RLS on with NO policy.

-- ── Sol's own secrets ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.platform_secrets (
  kind            TEXT PRIMARY KEY CHECK (length(kind) BETWEEN 1 AND 120),
  vault_secret_id UUID NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_secrets ENABLE ROW LEVEL SECURITY;

-- Empty value = remove it (the Vault row too), like set_tenant_secret.
CREATE OR REPLACE FUNCTION public.set_platform_secret(p_kind TEXT, p_value TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_existing UUID;
  v_vault    UUID;
  v_name     TEXT := 'platform:' || p_kind;
BEGIN
  IF p_kind IS NULL OR length(p_kind) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'platform_secret_invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT vault_secret_id INTO v_existing FROM public.platform_secrets WHERE kind = p_kind FOR UPDATE;
  IF p_value IS NULL OR length(trim(p_value)) = 0 THEN
    IF v_existing IS NOT NULL THEN
      DELETE FROM vault.secrets WHERE id = v_existing;
      DELETE FROM public.platform_secrets WHERE kind = p_kind;
    END IF;
    RETURN NULL;
  END IF;
  IF v_existing IS NOT NULL THEN
    PERFORM vault.update_secret(v_existing, p_value, v_name, NULL);
    UPDATE public.platform_secrets SET updated_at = now() WHERE kind = p_kind;
    RETURN v_existing;
  END IF;
  v_vault := vault.create_secret(p_value, v_name, 'Sol platform credential managed via public.platform_secrets');
  INSERT INTO public.platform_secrets (kind, vault_secret_id) VALUES (p_kind, v_vault);
  RETURN v_vault;
END $$;

CREATE OR REPLACE FUNCTION public.get_platform_secret(p_kind TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_vault UUID;
  v_value TEXT;
BEGIN
  SELECT vault_secret_id INTO v_vault FROM public.platform_secrets WHERE kind = p_kind;
  IF v_vault IS NULL THEN RETURN NULL; END IF;
  SELECT decrypted_secret INTO v_value FROM vault.decrypted_secrets WHERE id = v_vault;
  RETURN v_value;
END $$;

REVOKE ALL ON FUNCTION public.set_platform_secret(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_platform_secret(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_platform_secret(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_platform_secret(TEXT) TO service_role;

-- ── The photos of Sol's own posts ─────────────────────────────────────────
-- Private, JPEG only (the upload route turns every photo into one), 4 MB.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('platform-social', 'platform-social', FALSE, 4194304, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

-- ── Sol's own accounts ────────────────────────────────────────────────────
-- One sign-in waiting for its pick at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_social_channels_platform_pending
  ON public.social_channels (kind) WHERE tenant_id IS NULL AND status = 'pending';

-- ── Posts without a store or a piece ──────────────────────────────────────
ALTER TABLE public.social_posts
  ALTER COLUMN tenant_id DROP NOT NULL,
  ALTER COLUMN inventory_item_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS client_key UUID;
ALTER TABLE public.social_posts DROP CONSTRAINT IF EXISTS social_posts_owner;
ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_owner CHECK ((tenant_id IS NULL) = (inventory_item_id IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS uq_social_posts_client_key
  ON public.social_posts (client_key) WHERE client_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_social_posts_platform
  ON public.social_posts (created_at DESC) WHERE tenant_id IS NULL;
ALTER TABLE public.social_post_media ALTER COLUMN tenant_id DROP NOT NULL;

-- The guard, as in 0336, with client_key frozen too.
CREATE OR REPLACE FUNCTION public.social_posts_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'social_post_append_only' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.social_post_write', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'social_post_guarded' USING ERRCODE = 'P0001';
  END IF;
  -- Nested: PL/pgSQL does not short-circuit and the two tables differ.
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'social_posts' THEN
    IF (NEW.tenant_id, NEW.channel_id, NEW.inventory_item_id, NEW.format, NEW.source, NEW.created_at, NEW.created_by, NEW.client_key)
       IS DISTINCT FROM (OLD.tenant_id, OLD.channel_id, OLD.inventory_item_id, OLD.format, OLD.source, OLD.created_at, OLD.created_by, OLD.client_key)
       OR OLD.status IN ('posted', 'cancelled') THEN
      RAISE EXCEPTION 'social_post_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ── Queue one of Sol's own posts ──────────────────────────────────────────
-- p_paths: the photos in order, main first, each 'platform/<uuid>.jpg' in the
-- platform-social bucket (the app checked every file is there).
-- p_when: NULL or the past = now. The same p_client_key again = the post it
-- already made.
CREATE OR REPLACE FUNCTION public.social_post_create_platform(
  p_actor UUID, p_channel UUID, p_caption TEXT, p_paths TEXT[], p_when TIMESTAMPTZ, p_client_key UUID
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ch social_channels%ROWTYPE;
  v_caption TEXT := btrim(coalesce(p_caption, ''));
  v_n INTEGER := coalesce(array_length(p_paths, 1), 0);
  v_when TIMESTAMPTZ := CASE WHEN p_when IS NULL OR p_when <= now() THEN NULL ELSE p_when END;
  v_id UUID;
BEGIN
  IF p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_actor AND role = 'superadmin') THEN
    RAISE EXCEPTION 'social_not_superadmin' USING ERRCODE = 'P0001';
  END IF;
  IF p_client_key IS NULL THEN RAISE EXCEPTION 'social_post_invalid' USING ERRCODE = 'P0001'; END IF;
  SELECT id INTO v_id FROM social_posts WHERE client_key = p_client_key;
  IF FOUND THEN RETURN jsonb_build_object('id', v_id, 'duplicate', TRUE); END IF;

  SELECT * INTO ch FROM social_channels
   WHERE id = p_channel AND tenant_id IS NULL AND kind = 'instagram' AND status IN ('connected', 'needs_reconnect');
  IF NOT FOUND THEN RAISE EXCEPTION 'social_not_connected' USING ERRCODE = 'P0001'; END IF;
  IF ch.status = 'needs_reconnect' THEN RAISE EXCEPTION 'social_needs_reconnect' USING ERRCODE = 'P0001'; END IF;
  IF NOT ch.posting_on THEN RAISE EXCEPTION 'social_posting_off' USING ERRCODE = 'P0001'; END IF;
  IF length(v_caption) = 0 OR length(v_caption) > 2200 THEN RAISE EXCEPTION 'social_caption_invalid' USING ERRCODE = 'P0001'; END IF;
  IF v_n < 1 OR v_n > 10
     OR EXISTS (SELECT 1 FROM unnest(p_paths) x WHERE x IS NULL OR x !~ '^platform/[0-9a-f-]{36}\.jpg$')
     OR (SELECT count(DISTINCT x) FROM unnest(p_paths) x) <> v_n THEN
    RAISE EXCEPTION 'social_photos_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF v_when > now() + interval '180 days' THEN RAISE EXCEPTION 'social_schedule_invalid' USING ERRCODE = 'P0001'; END IF;

  PERFORM set_config('app.social_post_write', 'on', true);
  BEGIN
    INSERT INTO social_posts (tenant_id, channel_id, inventory_item_id, format, caption, status, source, created_by,
                              approved_at, approved_by, next_try_at, scheduled_for, client_key)
    VALUES (NULL, ch.id, NULL, CASE WHEN v_n > 1 THEN 'carousel' ELSE 'photo' END, v_caption, 'queued', 'manual', p_actor,
            now(), p_actor, coalesce(v_when, now()), v_when, p_client_key)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    -- The same press, a moment apart.
    PERFORM set_config('app.social_post_write', 'off', true);
    SELECT id INTO v_id FROM social_posts WHERE client_key = p_client_key;
    RETURN jsonb_build_object('id', v_id, 'duplicate', TRUE);
  END;
  INSERT INTO social_post_media (tenant_id, post_id, position, photo_id, storage_path)
  SELECT NULL, v_id, (u.ord - 1)::INTEGER, NULL, u.path
    FROM unnest(p_paths) WITH ORDINALITY AS u(path, ord);
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN jsonb_build_object('id', v_id, 'photos', v_n, 'scheduled_for', v_when, 'duplicate', FALSE);
END $$;

-- A new time for one of Sol's own posts that has not gone out (NULL or the
-- past = now).
CREATE OR REPLACE FUNCTION public.social_post_reschedule(p_actor UUID, p_post UUID, p_when TIMESTAMPTZ)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p social_posts%ROWTYPE;
  v_when TIMESTAMPTZ := CASE WHEN p_when IS NULL OR p_when <= now() THEN NULL ELSE p_when END;
BEGIN
  IF p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_actor AND role = 'superadmin') THEN
    RAISE EXCEPTION 'social_not_superadmin' USING ERRCODE = 'P0001';
  END IF;
  IF v_when > now() + interval '180 days' THEN RAISE EXCEPTION 'social_schedule_invalid' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM social_posts WHERE id = p_post AND tenant_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'social_post_not_found' USING ERRCODE = 'P0001'; END IF;
  IF p.status <> 'queued' THEN RAISE EXCEPTION 'social_post_changed:%', p.status USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.social_post_write', 'on', true);
  UPDATE social_posts SET next_try_at = coalesce(v_when, now()), scheduled_for = v_when WHERE id = p.id;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN jsonb_build_object('was', p.scheduled_for, 'scheduled_for', v_when);
END $$;

-- ── 0336's functions, now also for Sol's own posts (p_tenant NULL) ────────
-- A store ALWAYS passes its own id, so it can never reach a post of Sol's;
-- p_tenant NULL is the Admin console and needs a superadmin.
CREATE OR REPLACE FUNCTION public.social_post_decide(
  p_tenant UUID, p_actor UUID, p_post UUID, p_action TEXT, p_caption TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p social_posts%ROWTYPE;
  v_caption TEXT := NULLIF(btrim(coalesce(p_caption, '')), '');
BEGIN
  IF p_action NOT IN ('approve', 'edit', 'cancel', 'retry') THEN RAISE EXCEPTION 'social_post_invalid' USING ERRCODE = 'P0001'; END IF;
  IF v_caption IS NOT NULL AND length(v_caption) > 2200 THEN RAISE EXCEPTION 'social_caption_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_tenant IS NULL AND (p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_actor AND role = 'superadmin')) THEN
    RAISE EXCEPTION 'social_not_superadmin' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO p FROM social_posts WHERE id = p_post AND tenant_id IS NOT DISTINCT FROM p_tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'social_post_not_found' USING ERRCODE = 'P0001'; END IF;
  PERFORM set_config('app.social_post_write', 'on', true);
  IF p_action = 'approve' AND p.status = 'pending_approval' THEN
    UPDATE social_posts SET status = 'queued', caption = coalesce(v_caption, caption), approved_at = now(), approved_by = p_actor,
                            next_try_at = now() WHERE id = p.id;
  ELSIF p_action = 'edit' AND p.status IN ('pending_approval', 'queued', 'failed') AND v_caption IS NOT NULL THEN
    UPDATE social_posts SET caption = v_caption WHERE id = p.id;
  ELSIF p_action = 'cancel' AND p.status IN ('pending_approval', 'queued', 'failed') THEN
    UPDATE social_posts SET status = 'cancelled', closed_at = now(), closed_by = p_actor WHERE id = p.id;
  ELSIF p_action = 'retry' AND p.status = 'failed' THEN
    UPDATE social_post_media SET container_ref = NULL WHERE post_id = p.id;
    UPDATE social_posts SET status = 'queued', attempts = 0, next_try_at = now(), scheduled_for = NULL, container_ref = NULL,
                            error_code = NULL, error_text = NULL WHERE id = p.id;
  ELSE
    PERFORM set_config('app.social_post_write', 'off', true);
    RAISE EXCEPTION 'social_post_changed:%', p.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN jsonb_build_object('was', p.status, 'item', p.inventory_item_id);
END $$;

CREATE OR REPLACE FUNCTION public.social_posts_cancel_channel(p_tenant UUID, p_channel UUID, p_actor UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_n INTEGER;
BEGIN
  PERFORM set_config('app.social_post_write', 'on', true);
  UPDATE social_posts SET status = 'cancelled', closed_at = now(), closed_by = p_actor, error_code = 'channel_disconnected'
   WHERE tenant_id IS NOT DISTINCT FROM p_tenant AND channel_id = p_channel AND status IN ('pending_approval', 'queued', 'failed');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN v_n;
END $$;

-- The claim: a store's post needs its store's switch; one of Sol's own needs
-- only its account connected and on. The account must be the post's owner's.
CREATE OR REPLACE FUNCTION public.social_post_claim(p_limit INTEGER DEFAULT 5, p_per_channel INTEGER DEFAULT 2)
RETURNS TABLE (id UUID, tenant_id UUID, channel_id UUID, account_ref TEXT, inventory_item_id UUID, format TEXT,
               caption TEXT, container_ref TEXT, attempts INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r RECORD;
  v_taken JSONB := '{}'::jsonb;
  v_n INTEGER := 0;
  v_ch INTEGER;
  v_used INTEGER;
BEGIN
  PERFORM set_config('app.social_post_write', 'on', true);
  FOR r IN
    SELECT p.id, p.channel_id
      FROM social_posts p
      JOIN social_channels c ON c.id = p.channel_id AND c.status = 'connected' AND c.posting_on
                            AND c.tenant_id IS NOT DISTINCT FROM p.tenant_id
     WHERE ((p.status = 'queued' AND p.next_try_at <= now())
            OR (p.status = 'publishing' AND p.lease_until < now()))
       AND (p.tenant_id IS NULL
            OR EXISTS (SELECT 1 FROM tenants t
                        WHERE t.id = p.tenant_id AND t.has_social_posting AND t.is_active AND t.deleted_at IS NULL))
     ORDER BY p.next_try_at, p.created_at
     LIMIT 200
     FOR UPDATE OF p SKIP LOCKED
  LOOP
    EXIT WHEN v_n >= greatest(p_limit, 1);
    v_ch := coalesce((v_taken->>r.channel_id::TEXT)::INTEGER, 0);
    CONTINUE WHEN v_ch >= greatest(p_per_channel, 1);
    SELECT count(*) INTO v_used FROM social_posts x
     WHERE x.channel_id = r.channel_id
       AND ((x.status = 'posted' AND x.posted_at > now() - interval '24 hours')
            OR (x.status = 'publishing' AND x.lease_until >= now()));
    CONTINUE WHEN v_used >= 50;
    UPDATE social_posts SET status = 'publishing', lease_until = now() + interval '5 minutes' WHERE social_posts.id = r.id;
    v_taken := v_taken || jsonb_build_object(r.channel_id::TEXT, v_ch + 1);
    v_n := v_n + 1;
    RETURN QUERY
      SELECT p.id, p.tenant_id, p.channel_id, c.account_ref, p.inventory_item_id, p.format, p.caption, p.container_ref, p.attempts
        FROM social_posts p JOIN social_channels c ON c.id = p.channel_id WHERE p.id = r.id;
  END LOOP;
  PERFORM set_config('app.social_post_write', 'off', true);
END $$;

REVOKE ALL ON FUNCTION public.social_posts_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_create_platform(UUID, UUID, TEXT, TEXT[], TIMESTAMPTZ, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_reschedule(UUID, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_decide(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_posts_cancel_channel(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_claim(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_post_create_platform(UUID, UUID, TEXT, TEXT[], TIMESTAMPTZ, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_reschedule(UUID, UUID, TIMESTAMPTZ) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_decide(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_posts_cancel_channel(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_claim(INTEGER, INTEGER) TO service_role;

NOTIFY pgrst, 'reload schema';
