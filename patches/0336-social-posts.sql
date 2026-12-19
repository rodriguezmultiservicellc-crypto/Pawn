-- 0336: social posting S2 — post pieces from inventory to the store's
-- Instagram (plan docs/superpowers/plans/2026-12-19-social-posting.md, S2).
--
--   social_settings     per store: mode (ask each time | queue for approval |
--                       post automatically), the caption template, whether
--                       the price goes in, the hashtags.
--   social_posts        the queue. One row per piece and destination:
--                       pending_approval → queued → publishing → posted, or
--                       failed / cancelled. ONE live post per piece and
--                       account (unique index): a double click cannot queue two.
--   social_post_media   its photos, main photo first (at most 10), and the
--                       container Meta made for each.
--
-- The DATABASE owns the queue: a post is CLAIMED (queued → publishing, with a
-- lease) before Meta is called, the containers are saved as they are made, and
-- every outcome is written by social_post_done. What may be posted is ONE
-- rule, social_item_postable() = storefront_item_listed() (the same rule the
-- online store and the sales channels use: available, not held for an order,
-- not hidden, not a firearm, priced, not deleted) + at least one photo.
--
-- All three tables: RLS on, NO policy; written only by the functions below
-- (flag app.social_post_write). Nothing is deleted. Additive only.

CREATE TABLE IF NOT EXISTS public.social_settings (
  tenant_id        UUID PRIMARY KEY REFERENCES public.tenants(id),
  mode             TEXT NOT NULL DEFAULT 'ask' CHECK (mode IN ('ask', 'queue', 'auto')),
  caption_template TEXT NOT NULL DEFAULT E'{title}\n{price}\n\n{store_name} · {store_phone}'
                   CHECK (length(caption_template) BETWEEN 1 AND 1500),
  include_price    BOOLEAN NOT NULL DEFAULT TRUE,
  hashtags         TEXT NOT NULL DEFAULT '' CHECK (length(hashtags) <= 600),
  -- Post automatically: only pieces added from this moment on (never old stock).
  auto_since       TIMESTAMPTZ,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID REFERENCES auth.users(id),
  CONSTRAINT social_settings_auto CHECK ((mode = 'auto') = (auto_since IS NOT NULL))
);
ALTER TABLE public.social_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.social_posts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id),
  channel_id        UUID NOT NULL REFERENCES public.social_channels(id),
  inventory_item_id UUID NOT NULL REFERENCES public.inventory_items(id),
  format            TEXT NOT NULL CHECK (format IN ('photo', 'carousel')),
  caption           TEXT NOT NULL CHECK (length(caption) BETWEEN 1 AND 2200),
  status            TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('pending_approval', 'queued', 'publishing', 'posted', 'failed', 'cancelled')),
  source            TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  next_try_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  lease_until       TIMESTAMPTZ,
  container_ref     TEXT CHECK (container_ref IS NULL OR length(container_ref) <= 64),
  remote_media_id   TEXT CHECK (remote_media_id IS NULL OR length(remote_media_id) <= 64),
  permalink         TEXT CHECK (permalink IS NULL OR length(permalink) <= 500),
  error_code        TEXT CHECK (error_code IS NULL OR length(error_code) <= 60),
  error_text        TEXT CHECK (error_text IS NULL OR length(error_text) <= 300),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by        UUID REFERENCES auth.users(id),
  approved_at       TIMESTAMPTZ,
  approved_by       UUID REFERENCES auth.users(id),
  posted_at         TIMESTAMPTZ,
  closed_at         TIMESTAMPTZ,
  closed_by         UUID REFERENCES auth.users(id),
  CONSTRAINT social_posts_shape CHECK (
    ((status = 'posted') = (posted_at IS NOT NULL))
    AND ((status = 'publishing') = (lease_until IS NOT NULL))
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_social_posts_live
  ON public.social_posts (channel_id, inventory_item_id) WHERE status IN ('pending_approval', 'queued', 'publishing');
CREATE INDEX IF NOT EXISTS idx_social_posts_due ON public.social_posts (next_try_at) WHERE status IN ('queued', 'publishing');
CREATE INDEX IF NOT EXISTS idx_social_posts_tenant ON public.social_posts (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_posts_item ON public.social_posts (inventory_item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_social_posts_posted ON public.social_posts (channel_id, posted_at) WHERE status = 'posted';
ALTER TABLE public.social_posts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.social_post_media (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id),
  post_id       UUID NOT NULL REFERENCES public.social_posts(id),
  position      INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9),
  photo_id      UUID REFERENCES public.inventory_item_photos(id) ON DELETE SET NULL,
  storage_path  TEXT NOT NULL CHECK (length(storage_path) <= 500),
  container_ref TEXT CHECK (container_ref IS NULL OR length(container_ref) <= 64),
  UNIQUE (post_id, position)
);
ALTER TABLE public.social_post_media ENABLE ROW LEVEL SECURITY;

-- ── Guards ────────────────────────────────────────────────────────────────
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
    IF (NEW.tenant_id, NEW.channel_id, NEW.inventory_item_id, NEW.format, NEW.source, NEW.created_at, NEW.created_by)
       IS DISTINCT FROM (OLD.tenant_id, OLD.channel_id, OLD.inventory_item_id, OLD.format, OLD.source, OLD.created_at, OLD.created_by)
       OR OLD.status IN ('posted', 'cancelled') THEN
      RAISE EXCEPTION 'social_post_append_only' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_social_posts_guard ON public.social_posts;
CREATE TRIGGER trg_social_posts_guard BEFORE INSERT OR UPDATE OR DELETE ON public.social_posts
  FOR EACH ROW EXECUTE FUNCTION public.social_posts_guard();
DROP TRIGGER IF EXISTS trg_social_post_media_guard ON public.social_post_media;
CREATE TRIGGER trg_social_post_media_guard BEFORE INSERT OR UPDATE OR DELETE ON public.social_post_media
  FOR EACH ROW EXECUTE FUNCTION public.social_posts_guard();

-- ── What may be posted: NULL = yes, else why not ──────────────────────────
CREATE OR REPLACE FUNCTION public.social_item_postable(p_tenant UUID, p_item UUID)
RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i inventory_items%ROWTYPE;
BEGIN
  SELECT * INTO i FROM inventory_items WHERE id = p_item AND tenant_id = p_tenant;
  IF NOT FOUND OR i.deleted_at IS NOT NULL THEN RETURN 'not_found'; END IF;
  IF i.is_firearm THEN RETURN 'firearm'; END IF;
  IF i.status <> 'available' THEN RETURN 'not_available'; END IF;
  IF i.reserved_order_id IS NOT NULL THEN RETURN 'held'; END IF;
  IF i.is_hidden_from_catalog THEN RETURN 'hidden'; END IF;
  IF i.list_price IS NULL THEN RETURN 'no_price'; END IF;
  -- The ONE rule for "may be shown outside the store" (rules 69 / 73).
  IF NOT storefront_item_listed(i) THEN RETURN 'not_available'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inventory_item_photos WHERE item_id = i.id AND deleted_at IS NULL) THEN RETURN 'no_photo'; END IF;
  RETURN NULL;
END $$;

-- ── Settings ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.social_settings_save(
  p_tenant UUID, p_actor UUID, p_mode TEXT, p_template TEXT, p_include_price BOOLEAN, p_hashtags TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  old social_settings%ROWTYPE;
  v_since TIMESTAMPTZ;
BEGIN
  IF p_mode NOT IN ('ask', 'queue', 'auto') THEN RAISE EXCEPTION 'social_settings_invalid' USING ERRCODE = 'P0001'; END IF;
  IF p_template IS NULL OR length(btrim(p_template)) = 0 OR length(p_template) > 1500 OR length(coalesce(p_hashtags, '')) > 600 THEN
    RAISE EXCEPTION 'social_settings_invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO old FROM social_settings WHERE tenant_id = p_tenant FOR UPDATE;
  -- Turning automatic ON starts the clock now; staying on keeps it.
  v_since := CASE WHEN p_mode <> 'auto' THEN NULL WHEN old.mode = 'auto' THEN old.auto_since ELSE now() END;
  INSERT INTO social_settings (tenant_id, mode, caption_template, include_price, hashtags, auto_since, updated_by)
  VALUES (p_tenant, p_mode, p_template, coalesce(p_include_price, TRUE), coalesce(p_hashtags, ''), v_since, p_actor)
  ON CONFLICT (tenant_id) DO UPDATE
    SET mode = EXCLUDED.mode, caption_template = EXCLUDED.caption_template, include_price = EXCLUDED.include_price,
        hashtags = EXCLUDED.hashtags, auto_since = EXCLUDED.auto_since, updated_by = EXCLUDED.updated_by, updated_at = now();
  RETURN jsonb_build_object('old_mode', old.mode, 'mode', p_mode);
END $$;

-- ── Queue a post ──────────────────────────────────────────────────────────
-- p_status: 'queued' (goes out) | 'pending_approval' (a manager approves first).
CREATE OR REPLACE FUNCTION public.social_post_create(
  p_tenant UUID, p_actor UUID, p_item UUID, p_caption TEXT, p_status TEXT, p_source TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ch social_channels%ROWTYPE;
  v_caption TEXT := btrim(coalesce(p_caption, ''));
  v_why TEXT;
  v_n INTEGER;
  v_id UUID;
BEGIN
  IF p_status NOT IN ('queued', 'pending_approval') OR p_source NOT IN ('manual', 'auto') THEN
    RAISE EXCEPTION 'social_post_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tenants WHERE id = p_tenant AND has_social_posting AND is_active) THEN
    RAISE EXCEPTION 'social_switch_off' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO ch FROM social_channels
   WHERE tenant_id = p_tenant AND kind = 'instagram' AND status IN ('connected', 'needs_reconnect');
  IF NOT FOUND THEN RAISE EXCEPTION 'social_not_connected' USING ERRCODE = 'P0001'; END IF;
  IF ch.status = 'needs_reconnect' THEN RAISE EXCEPTION 'social_needs_reconnect' USING ERRCODE = 'P0001'; END IF;
  IF NOT ch.posting_on THEN RAISE EXCEPTION 'social_posting_off' USING ERRCODE = 'P0001'; END IF;
  IF length(v_caption) = 0 OR length(v_caption) > 2200 THEN RAISE EXCEPTION 'social_caption_invalid' USING ERRCODE = 'P0001'; END IF;
  v_why := social_item_postable(p_tenant, p_item);
  IF v_why IS NOT NULL THEN RAISE EXCEPTION 'social_item_refused:%', v_why USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM social_posts WHERE channel_id = ch.id AND inventory_item_id = p_item
              AND status IN ('pending_approval', 'queued', 'publishing')) THEN
    RAISE EXCEPTION 'social_post_exists' USING ERRCODE = 'P0001';
  END IF;
  SELECT least(count(*), 10) INTO v_n FROM inventory_item_photos WHERE item_id = p_item AND deleted_at IS NULL;

  PERFORM set_config('app.social_post_write', 'on', true);
  BEGIN
    INSERT INTO social_posts (tenant_id, channel_id, inventory_item_id, format, caption, status, source, created_by,
                              approved_at, approved_by)
    VALUES (p_tenant, ch.id, p_item, CASE WHEN v_n > 1 THEN 'carousel' ELSE 'photo' END, v_caption, p_status, p_source, p_actor,
            CASE WHEN p_status = 'queued' THEN now() END, CASE WHEN p_status = 'queued' THEN p_actor END)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'social_post_exists' USING ERRCODE = 'P0001';
  END;
  INSERT INTO social_post_media (tenant_id, post_id, position, photo_id, storage_path)
  SELECT p_tenant, v_id, (row_number() OVER (ORDER BY ph.is_primary DESC, ph.position, ph.created_at))::INTEGER - 1, ph.id, ph.storage_path
    FROM inventory_item_photos ph WHERE ph.item_id = p_item AND ph.deleted_at IS NULL
   ORDER BY ph.is_primary DESC, ph.position, ph.created_at LIMIT 10;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN jsonb_build_object('id', v_id, 'photos', v_n, 'status', p_status);
END $$;

-- ── A person's decision on a post ─────────────────────────────────────────
-- approve: pending_approval → queued (p_caption, when given, replaces the text)
-- edit:    the caption of a post not yet being published
-- cancel:  pending_approval | queued | failed → cancelled
-- retry:   failed → queued, from the start
CREATE OR REPLACE FUNCTION public.social_post_decide(
  p_tenant UUID, p_actor UUID, p_post UUID, p_action TEXT, p_caption TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p social_posts%ROWTYPE;
  v_caption TEXT := NULLIF(btrim(coalesce(p_caption, '')), '');
BEGIN
  IF p_action NOT IN ('approve', 'edit', 'cancel', 'retry') THEN RAISE EXCEPTION 'social_post_invalid' USING ERRCODE = 'P0001'; END IF;
  IF v_caption IS NOT NULL AND length(v_caption) > 2200 THEN RAISE EXCEPTION 'social_caption_invalid' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO p FROM social_posts WHERE id = p_post AND tenant_id = p_tenant FOR UPDATE;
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
    UPDATE social_posts SET status = 'queued', attempts = 0, next_try_at = now(), container_ref = NULL,
                            error_code = NULL, error_text = NULL WHERE id = p.id;
  ELSE
    PERFORM set_config('app.social_post_write', 'off', true);
    RAISE EXCEPTION 'social_post_changed:%', p.status USING ERRCODE = 'P0001';
  END IF;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN jsonb_build_object('was', p.status, 'item', p.inventory_item_id);
END $$;

-- Disconnecting an account cancels what was still waiting on it.
CREATE OR REPLACE FUNCTION public.social_posts_cancel_channel(p_tenant UUID, p_channel UUID, p_actor UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_n INTEGER;
BEGIN
  PERFORM set_config('app.social_post_write', 'on', true);
  UPDATE social_posts SET status = 'cancelled', closed_at = now(), closed_by = p_actor, error_code = 'channel_disconnected'
   WHERE tenant_id = p_tenant AND channel_id = p_channel AND status IN ('pending_approval', 'queued', 'failed');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN v_n;
END $$;

-- ── The publish job's side ────────────────────────────────────────────────
-- Claims what is due: queued posts, and publishing ones whose lease ran out (a
-- run that died — it resumes from the containers it saved). Only on a
-- connected, switched-on account of a store with the switch on. At most
-- p_per_channel per account per call, and never past 50 posts in 24 hours per
-- account (posted + in flight): the rest simply wait.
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
      JOIN tenants t ON t.id = p.tenant_id AND t.has_social_posting AND t.is_active AND t.deleted_at IS NULL
     WHERE (p.status = 'queued' AND p.next_try_at <= now())
        OR (p.status = 'publishing' AND p.lease_until < now())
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

-- The containers Meta made, saved as they are made (a retry never makes them twice).
-- p_media: [ { id, container } ]
CREATE OR REPLACE FUNCTION public.social_post_progress(p_post UUID, p_container TEXT, p_media JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM set_config('app.social_post_write', 'on', true);
  UPDATE social_post_media m SET container_ref = left(e->>'container', 64)
    FROM jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) e
   WHERE m.post_id = p_post AND m.id = (e->>'id')::UUID AND e->>'container' IS NOT NULL;
  UPDATE social_posts SET container_ref = coalesce(left(p_container, 64), container_ref),
                          lease_until = now() + interval '5 minutes'
   WHERE id = p_post AND status = 'publishing';
  PERFORM set_config('app.social_post_write', 'off', true);
END $$;

-- How a claimed post ended this run.
--   posted     it is on Instagram
--   wait       nothing wrong, not yet (Meta still processing): back in the queue, no attempt counted
--   retry      a passing failure: attempt + 1, back in the queue later; the 5th = failed
--   failed     Meta refused it for good
--   cancelled  it may no longer be posted (the piece sold, the account was disconnected)
-- p_reset: forget the containers (they errored or expired) so the next try starts over.
CREATE OR REPLACE FUNCTION public.social_post_done(
  p_post UUID, p_outcome TEXT, p_media_id TEXT, p_permalink TEXT, p_error_code TEXT, p_error_text TEXT,
  p_wait_seconds INTEGER, p_reset BOOLEAN
) RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p social_posts%ROWTYPE;
  v_status TEXT;
  v_attempts INTEGER;
BEGIN
  IF p_outcome NOT IN ('posted', 'wait', 'retry', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'social_post_invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO p FROM social_posts WHERE id = p_post FOR UPDATE;
  IF NOT FOUND OR p.status <> 'publishing' THEN RETURN NULL; END IF;
  PERFORM set_config('app.social_post_write', 'on', true);
  IF coalesce(p_reset, FALSE) AND p_outcome IN ('wait', 'retry') THEN
    UPDATE social_post_media SET container_ref = NULL WHERE post_id = p.id;
  END IF;
  IF p_outcome = 'posted' THEN
    UPDATE social_posts SET status = 'posted', posted_at = now(), lease_until = NULL,
           remote_media_id = left(p_media_id, 64), permalink = left(p_permalink, 500), error_code = NULL, error_text = NULL
     WHERE id = p.id;
    v_status := 'posted';
  ELSIF p_outcome = 'wait' THEN
    UPDATE social_posts SET status = 'queued', lease_until = NULL,
           next_try_at = now() + make_interval(secs => greatest(coalesce(p_wait_seconds, 60), 30)),
           container_ref = CASE WHEN coalesce(p_reset, FALSE) THEN NULL ELSE container_ref END
     WHERE id = p.id;
    v_status := 'queued';
  ELSIF p_outcome = 'retry' THEN
    v_attempts := p.attempts + 1;
    v_status := CASE WHEN v_attempts >= 5 THEN 'failed' ELSE 'queued' END;
    UPDATE social_posts SET status = v_status, attempts = v_attempts, lease_until = NULL,
           next_try_at = now() + (ARRAY[interval '1 minute', interval '5 minutes', interval '15 minutes', interval '1 hour', interval '1 hour'])[least(v_attempts, 5)],
           container_ref = CASE WHEN coalesce(p_reset, FALSE) THEN NULL ELSE container_ref END,
           error_code = left(p_error_code, 60), error_text = left(p_error_text, 300)
     WHERE id = p.id;
  ELSIF p_outcome = 'failed' THEN
    UPDATE social_posts SET status = 'failed', lease_until = NULL, error_code = left(p_error_code, 60), error_text = left(p_error_text, 300)
     WHERE id = p.id;
    v_status := 'failed';
  ELSE
    UPDATE social_posts SET status = 'cancelled', lease_until = NULL, closed_at = now(), error_code = left(p_error_code, 60)
     WHERE id = p.id;
    v_status := 'cancelled';
  END IF;
  PERFORM set_config('app.social_post_write', 'off', true);
  RETURN v_status;
END $$;

-- "Post automatically": new pieces (added since the store turned it on, and in
-- the last 7 days) that may be posted and were never queued on that account.
CREATE OR REPLACE FUNCTION public.social_auto_candidates(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (tenant_id UUID, inventory_item_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.tenant_id, i.id
    FROM social_settings s
    JOIN tenants t ON t.id = s.tenant_id AND t.has_social_posting AND t.is_active AND t.deleted_at IS NULL
    JOIN social_channels c ON c.tenant_id = s.tenant_id AND c.kind = 'instagram' AND c.status = 'connected' AND c.posting_on
    JOIN inventory_items i ON i.tenant_id = s.tenant_id
   WHERE s.mode = 'auto'
     AND i.created_at >= s.auto_since AND i.created_at > now() - interval '7 days'
     AND i.deleted_at IS NULL AND i.status = 'available'
     AND social_item_postable(i.tenant_id, i.id) IS NULL
     AND NOT EXISTS (SELECT 1 FROM social_posts p WHERE p.channel_id = c.id AND p.inventory_item_id = i.id)
   ORDER BY i.created_at
   LIMIT greatest(p_limit, 1)
$$;

REVOKE ALL ON FUNCTION public.social_posts_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_item_postable(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_settings_save(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_create(UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_decide(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_posts_cancel_channel(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_claim(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_progress(UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_post_done(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.social_auto_candidates(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.social_item_postable(UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_settings_save(UUID, UUID, TEXT, TEXT, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_create(UUID, UUID, UUID, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_decide(UUID, UUID, UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_posts_cancel_channel(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_claim(INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_progress(UUID, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_post_done(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.social_auto_candidates(INTEGER) TO service_role;

NOTIFY pgrst, 'reload schema';
