-- 0246 — Sales CRM (clienteling): a third outcome for a text / email touch,
-- 'unknown' (code review of phase 3, 2026-12-15). Apply AFTER 0245.
--
-- 'sent'    = the text / email service took it.
-- 'failed'  = the service REFUSED it: nothing went.
-- 'unknown' = the request went and no answer was read (a timeout, a dropped
--             connection): the message may be with the customer. It was
--             written as 'failed' and told as "Not sent", which invited a
--             second send of the same message.
--
-- Only the outcomes of kinds 'text' and 'email' change; a call or a visit is
-- never 'unknown'. Every other rule of the constraint is as 0245 wrote it.
-- The list is also TOUCH_OUTCOMES in src/lib/clienteling/touches.ts — change
-- both.
--
-- Rollback: re-add the constraint as in 0245 (first make sure no row has
-- outcome = 'unknown').
-- ============================================================================

ALTER TABLE public.customer_touches
  DROP CONSTRAINT IF EXISTS customer_touches_outcome,
  ADD CONSTRAINT customer_touches_outcome CHECK (
       (kind = 'call'  AND outcome IN ('reached', 'voicemail', 'no_answer', 'wrong_number'))
    OR (kind = 'visit' AND outcome IN ('came_in', 'no_show'))
    OR (kind IN ('text', 'email') AND outcome IN ('sent', 'failed', 'unknown'))
  );
