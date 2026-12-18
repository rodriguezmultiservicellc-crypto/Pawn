-- 0323 — The store's answers for its AI phone agent (Eddy, 2026-12-18, from
-- his "Call agent setup questionnaire"): Settings → Phone agent, owner /
-- chain_admin. Only what Sol does not already hold (greeting, languages,
-- callback time, price policy, IDs, payments, visit notes, extra facts, things
-- never to say, holiday hours, which live lookups are on). The shape and every
-- rule are readVoiceProfile / cleanVoiceProfile (src/lib/voice/agent-profile.ts);
-- the CHECK caps the size. The prompt is built from it by defaultVoicePrompt
-- and still reaches Retell only with Admin's "Save and send to Retell".

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS retell_profile jsonb
    CHECK (retell_profile IS NULL OR (jsonb_typeof(retell_profile) = 'object' AND pg_column_size(retell_profile) <= 20000)),
  ADD COLUMN IF NOT EXISTS retell_profile_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS retell_profile_updated_by uuid REFERENCES auth.users(id);

NOTIFY pgrst, 'reload schema';
