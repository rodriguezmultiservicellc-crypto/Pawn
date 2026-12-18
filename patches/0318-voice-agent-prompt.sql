-- 0318 — The store's AI phone agent prompt, kept in Sol and sent to Retell
-- (Eddy, 2026-12-18: the agent copied from RMS still answered with RMS's
-- information). Admin > Tenants > the store > Modules: the prompt (pre-filled
-- from the store's own details, defaultVoicePrompt) and "Save and send to
-- Retell", which writes it onto the store's agent with the server's
-- RETELL_API_KEY and publishes it (src/lib/voice/retell-api.ts).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS retell_prompt text CHECK (retell_prompt IS NULL OR length(retell_prompt) <= 30000),
  ADD COLUMN IF NOT EXISTS retell_pushed_at timestamptz;

NOTIFY pgrst, 'reload schema';
