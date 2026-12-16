-- 0263 — An online order follows its sale when the sale is VOIDED (Eddy,
-- 2026-12-16: "I voided the sale S-000133 but WO-000003 did not get voided").
--
-- Voiding the sale of a paid online order (website, Sol's own store, live
-- sale) refunded the card and put the piece back, but left the order 'ready',
-- so the shopper's order page and the website still said it was coming.
--
-- Now: the moment a sale becomes 'voided', every online order booked on it
-- that is not already closed becomes 'cancelled' with refund_reason
-- 'sale_voided'. The order's own status ping (0254/0255 statement trigger on
-- online_orders) tells the website. Nothing else changes: the void itself
-- still decides the money and the stock.
--
-- Also fixes WO-000003 (Eddy's Jewelers), voided before this patch.

CREATE OR REPLACE FUNCTION public.online_order_follow_sale_void()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE online_orders
     SET status = 'cancelled',
         refund_reason = COALESCE(refund_reason, 'sale_voided')
   WHERE tenant_id = NEW.tenant_id
     AND sale_id = NEW.id
     AND status NOT IN ('cancelled', 'expired');
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_online_order_follow_sale_void ON public.sales;
CREATE TRIGGER trg_online_order_follow_sale_void
  AFTER UPDATE OF status ON public.sales
  FOR EACH ROW
  WHEN (NEW.status = 'voided' AND OLD.status IS DISTINCT FROM 'voided')
  EXECUTE FUNCTION public.online_order_follow_sale_void();

REVOKE ALL ON FUNCTION public.online_order_follow_sale_void() FROM PUBLIC, anon, authenticated;

-- Orders whose sale was voided before this patch (WO-000003).
UPDATE public.online_orders o
   SET status = 'cancelled',
       refund_reason = COALESCE(o.refund_reason, 'sale_voided')
  FROM public.sales s
 WHERE s.id = o.sale_id
   AND s.tenant_id = o.tenant_id
   AND s.status = 'voided'
   AND o.status NOT IN ('cancelled', 'expired');

NOTIFY pgrst, 'reload schema';
