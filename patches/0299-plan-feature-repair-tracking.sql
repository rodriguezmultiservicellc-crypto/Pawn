-- 0299 — plan feature 'repair_tracking' (Eddy, 2026-12-17: "Repair tracking
-- on the Jewelry plan too").
--
-- The repair tracking page (/t/<token>) and the ready-for-pickup reminders
-- come with EVERY plan that has Repair: Jewelry, Jewelry Suite,
-- Jewelry + Pawn Suite and Chain. Like every plan feature (rule 76) this only
-- DESCRIBES the plan: the repair module stays the store's own
-- tenants.has_repair switch, and nothing is gated on the key.
-- Idempotent: the key is added only where it is missing.

UPDATE public.subscription_plans
   SET features = features || '["repair_tracking"]'::jsonb
 WHERE code IN ('jewelry', 'jewelry_suite', 'jewelry_pawn_suite', 'chain')
   AND NOT features ? 'repair_tracking';

UPDATE public.subscription_plans
   SET description = 'Sales + Repair: the counter and the repair room, with the repair tracking page and ready-for-pickup reminders.'
 WHERE code = 'jewelry';
