-- 0320 — AI phone answering, phase 2 (Eddy, 2026-12-18: "send to different
-- numbers depending the time" + "customer calls and says I have repair 41025,
-- is it ready").
--
-- tenants.retell_transfer_schedule: rules [{ days, from, to, number }] checked
-- in the store's timezone at the start of each call (Retell's inbound webhook
-- → /api/webhooks/retell/<tenant>/inbound, the dynamic variable
-- transfer_number); outside every rule = retell_transfer_number, else the
-- store's phone. Every rule is cleanTransferSchedule
-- (src/lib/voice/transfer-schedule.ts); the CHECK keeps the shape and the
-- count (TRANSFER_RULES_MAX — change both).
--
-- The repair status lookup needs no table: the agent's repair_status function
-- reads repair_tickets live with the service role after Retell's signature and
-- the store's own agent are checked (src/lib/voice/functions-server.ts).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS retell_transfer_schedule jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(retell_transfer_schedule) = 'array' AND jsonb_array_length(retell_transfer_schedule) <= 14);

NOTIFY pgrst, 'reload schema';
