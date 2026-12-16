-- 0265 — A website goes live only when Sol approves it (Eddy, 2026-12-16;
-- plan docs/superpowers/plans/2026-12-16-storefront-sandbox.md).
--
-- "The store owner doesn't really understand what that means": a website an
-- owner adds starts WAITING for Sol's approval. No live token can be made for
-- it, it is not billed (rule 70: billing starts at approval), and the API
-- answers `site_not_approved` for it. The owner presses "Ask Sol to go live";
-- the superadmin approves or declines (with a reason) on Admin > Website
-- approvals, and may later withdraw an approval (→ declined, with a reason).
--
-- 1. storefront_sites.approval  pending | approved | declined
--    + approval_requested_at / _by   (the owner asked; NULL = not asked yet)
--    + approval_decided_at / _by     (Sol decided; _by NULL = grandfathered)
--    + approval_decline_reason       (declined only, 3–500 characters)
--    Existing sites are GRANDFATHERED as approved (ADD COLUMN … DEFAULT fills
--    them without firing a trigger or moving updated_at); new ones start
--    pending.
-- 2. Those six columns are written ONLY by the two functions below (guard
--    trigger, flag app.storefront_approval):
--      storefront_site_request_approval(tenant, site, actor) → requested |
--        already_requested | approved
--      storefront_site_decide(site, 'approve' | 'decline', reason, actor,
--        expected state) — the actor must be a superadmin.
-- 3. A token is made only for an approved site (storefront_tokens_guard).
--
-- Service role only (rule 53). The app checks requireOwner / requireSuperAdmin
-- first; billing goes through changeSitesWithBilling around the decision.
--
-- Rollback: DROP FUNCTION storefront_site_request_approval(UUID, UUID, UUID),
-- storefront_site_decide(UUID, TEXT, TEXT, UUID, TEXT); DROP TRIGGER
-- trg_storefront_sites_approval_guard ON storefront_sites; DROP FUNCTION
-- storefront_sites_approval_guard(); restore storefront_tokens_guard from
-- 0253; ALTER TABLE storefront_sites DROP the six approval_* / approval
-- columns (their CHECKs go with them).
-- ============================================================================

-- 1. Columns ------------------------------------------------------------------
ALTER TABLE public.storefront_sites
  ADD COLUMN IF NOT EXISTS approval TEXT NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS approval_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_requested_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS approval_decided_by UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS approval_decline_reason TEXT;
-- The defaults above only fill the sites that exist today (grandfathered).
ALTER TABLE public.storefront_sites ALTER COLUMN approval SET DEFAULT 'pending';
ALTER TABLE public.storefront_sites ALTER COLUMN approval_decided_at DROP DEFAULT;

ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_approval_check;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_approval_check CHECK (approval IN ('pending', 'approved', 'declined'));
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_approval_decided;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_approval_decided CHECK ((approval = 'pending') = (approval_decided_at IS NULL));
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_approval_reason;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_approval_reason CHECK (
    (approval = 'declined') = (approval_decline_reason IS NOT NULL)
    AND (approval_decline_reason IS NULL OR length(btrim(approval_decline_reason)) BETWEEN 3 AND 500));
ALTER TABLE public.storefront_sites DROP CONSTRAINT IF EXISTS storefront_sites_approval_requested;
ALTER TABLE public.storefront_sites
  ADD CONSTRAINT storefront_sites_approval_requested CHECK (
    (approval_requested_at IS NULL) = (approval_requested_by IS NULL));

CREATE INDEX IF NOT EXISTS idx_storefront_sites_approval_waiting
  ON public.storefront_sites (approval_requested_at)
  WHERE approval = 'pending' AND deleted_at IS NULL;

-- 2. Guard ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.storefront_sites_approval_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.storefront_approval', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.approval <> 'pending' OR NEW.approval_requested_at IS NOT NULL OR NEW.approval_requested_by IS NOT NULL
       OR NEW.approval_decided_at IS NOT NULL OR NEW.approval_decided_by IS NOT NULL
       OR NEW.approval_decline_reason IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_site_approval_frozen' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.approval IS DISTINCT FROM OLD.approval
     OR NEW.approval_requested_at IS DISTINCT FROM OLD.approval_requested_at
     OR NEW.approval_requested_by IS DISTINCT FROM OLD.approval_requested_by
     OR NEW.approval_decided_at IS DISTINCT FROM OLD.approval_decided_at
     OR NEW.approval_decided_by IS DISTINCT FROM OLD.approval_decided_by
     OR NEW.approval_decline_reason IS DISTINCT FROM OLD.approval_decline_reason THEN
    RAISE EXCEPTION 'storefront_site_approval_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_storefront_sites_approval_guard ON public.storefront_sites;
CREATE TRIGGER trg_storefront_sites_approval_guard
  BEFORE INSERT OR UPDATE ON public.storefront_sites
  FOR EACH ROW EXECUTE FUNCTION public.storefront_sites_approval_guard();

-- 3. The owner asks Sol --------------------------------------------------------
-- requested          asked now (first time, or again after a decline)
-- already_requested  waiting already: nothing written
-- approved           live already: nothing written
CREATE OR REPLACE FUNCTION public.storefront_site_request_approval(p_tenant_id UUID, p_site_id UUID, p_actor UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_site storefront_sites%ROWTYPE;
BEGIN
  IF p_actor IS NULL THEN
    RAISE EXCEPTION 'storefront_site_actor_required' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_site FROM storefront_sites
   WHERE id = p_site_id AND tenant_id = p_tenant_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'storefront_site_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF v_site.approval = 'approved' THEN
    RETURN 'approved';
  END IF;
  IF v_site.approval = 'pending' AND v_site.approval_requested_at IS NOT NULL THEN
    RETURN 'already_requested';
  END IF;
  PERFORM set_config('app.storefront_approval', 'on', true);
  UPDATE storefront_sites
     SET approval = 'pending',
         approval_requested_at = now(),
         approval_requested_by = p_actor,
         approval_decided_at = NULL,
         approval_decided_by = NULL,
         approval_decline_reason = NULL
   WHERE id = v_site.id;
  PERFORM set_config('app.storefront_approval', 'off', true);
  RETURN 'requested';
END;
$$;

-- 4. Sol decides ---------------------------------------------------------------
-- approve: pending → approved. decline: pending → declined, or approved →
-- declined (withdrawn). p_expect = the state the admin's page showed: a
-- different state now = storefront_site_approval_changed (nothing written).
CREATE OR REPLACE FUNCTION public.storefront_site_decide(
  p_site_id UUID, p_decision TEXT, p_reason TEXT, p_actor UUID, p_expect TEXT)
RETURNS TABLE (o_tenant_id UUID, o_from TEXT, o_to TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_site   storefront_sites%ROWTYPE;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_to     TEXT;
BEGIN
  IF p_actor IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_actor AND role = 'superadmin') THEN
    RAISE EXCEPTION 'storefront_site_not_superadmin' USING ERRCODE = 'P0001';
  END IF;
  IF p_decision NOT IN ('approve', 'decline') THEN
    RAISE EXCEPTION 'storefront_site_bad_decision' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO v_site FROM storefront_sites WHERE id = p_site_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'storefront_site_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_expect IS DISTINCT FROM v_site.approval THEN
    RAISE EXCEPTION 'storefront_site_approval_changed' USING ERRCODE = 'P0001';
  END IF;

  IF p_decision = 'approve' THEN
    IF v_site.approval <> 'pending' THEN
      RAISE EXCEPTION 'storefront_site_approval_changed' USING ERRCODE = 'P0001';
    END IF;
    v_to := 'approved';
    v_reason := NULL;
  ELSE
    IF v_site.approval NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'storefront_site_approval_changed' USING ERRCODE = 'P0001';
    END IF;
    IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
      RAISE EXCEPTION 'storefront_site_bad_reason' USING ERRCODE = 'P0001';
    END IF;
    v_to := 'declined';
  END IF;

  PERFORM set_config('app.storefront_approval', 'on', true);
  UPDATE storefront_sites
     SET approval = v_to,
         approval_decided_at = now(),
         approval_decided_by = p_actor,
         approval_decline_reason = v_reason
   WHERE id = v_site.id;
  PERFORM set_config('app.storefront_approval', 'off', true);

  RETURN QUERY SELECT v_site.tenant_id, v_site.approval, v_to;
END;
$$;

-- 5. Tokens only for an approved site (0253's guard + that one check) ----------
CREATE OR REPLACE FUNCTION public.storefront_tokens_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'storefront_token_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL OR NEW.last_used_at IS NOT NULL THEN
      RAISE EXCEPTION 'storefront_token_bad_start' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storefront_sites s
                    WHERE s.id = NEW.site_id AND s.tenant_id = NEW.tenant_id AND s.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'storefront_token_wrong_site' USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storefront_sites s WHERE s.id = NEW.site_id AND s.approval = 'approved') THEN
      RAISE EXCEPTION 'storefront_token_site_not_approved' USING ERRCODE = 'P0001';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.site_id <> OLD.site_id
     OR NEW.token_hash <> OLD.token_hash OR NEW.token_hint <> OLD.token_hint
     OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at <> OLD.created_at
     OR (NEW.last_used_at IS DISTINCT FROM OLD.last_used_at
         AND (NEW.last_used_at IS NULL OR (OLD.last_used_at IS NOT NULL AND NEW.last_used_at < OLD.last_used_at))) THEN
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.revoked_by IS DISTINCT FROM OLD.revoked_by THEN
      RAISE EXCEPTION 'storefront_token_revoked' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.revoked_by IS NOT NULL THEN
    NEW.revoked_at := now();
  ELSIF NEW.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'storefront_token_frozen' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- Locks (rule 53) -----------------------------------------------------------------
REVOKE ALL ON FUNCTION public.storefront_sites_approval_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_tokens_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_site_request_approval(UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.storefront_site_decide(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.storefront_site_request_approval(UUID, UUID, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.storefront_site_decide(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
