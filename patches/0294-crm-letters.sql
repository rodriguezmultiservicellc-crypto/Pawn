-- 0294 — letters to CRM prospects (Eddy, 2026-12-17: a Sunbiz lead has no
-- phone or email, so the first contact is a printed letter; "multiple letters
-- depending if it's the first or a special promotion, an AI written and custom
-- manual created letters").
--
--   crm_letter_templates  reusable letters with {{variables}} (first contact,
--                         follow-up, promotion, custom), one language each.
--                         Removed with deleted_at.
--   crm_letters           one prospect's letter, every variable filled, with
--                         the recipient block as it printed. Body is edited
--                         only until it is first printed (guard trigger);
--                         removed with deleted_at.
-- Platform data (rule 49): no tenant_id, RLS on, NO policy — admin client
-- after requireSuperAdmin(). The kind / language / source lists are
-- src/lib/crm/letters.ts AND the CHECKs here: change both.
--
-- Rollback: DROP TABLE public.crm_letters, public.crm_letter_templates.

CREATE TABLE IF NOT EXISTS public.crm_letter_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind        text NOT NULL CHECK (kind IN ('first_contact', 'follow_up', 'promotion', 'custom')),
  language    text NOT NULL CHECK (language IN ('en', 'es')),
  body        text NOT NULL CHECK (length(body) BETWEEN 20 AND 6000),
  created_by  uuid REFERENCES auth.users(id),
  updated_by  uuid REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
ALTER TABLE public.crm_letter_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_letter_templates FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.crm_letters (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id      uuid NOT NULL REFERENCES public.crm_leads(id),
  template_id  uuid REFERENCES public.crm_letter_templates(id) ON DELETE SET NULL,
  kind         text NOT NULL CHECK (kind IN ('first_contact', 'follow_up', 'promotion', 'custom')),
  language     text NOT NULL CHECK (language IN ('en', 'es')),
  source       text NOT NULL CHECK (source IN ('template', 'ai', 'manual')),
  title        text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  body         text NOT NULL CHECK (length(body) BETWEEN 20 AND 6000 AND body !~ '\{\{[^}]*\}\}'),
  recipient    text[] NOT NULL CHECK (cardinality(recipient) BETWEEN 1 AND 6),
  letter_date  date NOT NULL,
  printed_at   timestamptz,
  print_count  integer NOT NULL DEFAULT 0 CHECK (print_count >= 0),
  mailed_at    timestamptz,
  created_by   uuid REFERENCES auth.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz,
  deleted_by   uuid REFERENCES auth.users(id)
);
CREATE INDEX IF NOT EXISTS idx_crm_letters_lead ON public.crm_letters (lead_id, created_at DESC) WHERE deleted_at IS NULL;
ALTER TABLE public.crm_letters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.crm_letters FROM anon, authenticated;

-- A printed letter is what was mailed: its words, date and recipient freeze.
CREATE OR REPLACE FUNCTION public.crm_letters_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'crm_letter_no_delete' USING ERRCODE = 'P0001';
  END IF;
  IF OLD.printed_at IS NOT NULL AND (
       NEW.body IS DISTINCT FROM OLD.body OR NEW.title IS DISTINCT FROM OLD.title
    OR NEW.recipient IS DISTINCT FROM OLD.recipient OR NEW.letter_date IS DISTINCT FROM OLD.letter_date
    OR NEW.language IS DISTINCT FROM OLD.language OR NEW.kind IS DISTINCT FROM OLD.kind
    OR NEW.lead_id IS DISTINCT FROM OLD.lead_id OR NEW.printed_at IS NULL) THEN
    RAISE EXCEPTION 'crm_letter_printed' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.lead_id IS DISTINCT FROM OLD.lead_id THEN
    RAISE EXCEPTION 'crm_letter_lead_fixed' USING ERRCODE = 'P0001';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_crm_letters_guard ON public.crm_letters;
CREATE TRIGGER trg_crm_letters_guard
  BEFORE UPDATE OR DELETE ON public.crm_letters
  FOR EACH ROW EXECUTE FUNCTION public.crm_letters_guard();

-- ── Starter letters (only when the table is empty) ────────────────────────
INSERT INTO public.crm_letter_templates (name, kind, language, body)
SELECT v.name, v.kind, v.language, v.body
FROM (VALUES
('First letter: welcome', 'first_contact', 'en', $b$Dear {{contact}},

Congratulations on opening {{company}}. Starting a new business takes work, and we would like to make the counter side of it easier.

Sol Jewelry Suite is a program made for jewelry stores and pawn shops, built by people who run one in Tampa. From one screen your store can ring up sales and layaways, keep every piece of inventory with its photos and tags, take in repairs and follow each one until pickup, and, for pawn shops in Florida, write pawn tickets the way state law asks. It works in English and Spanish, in the browser of the computer you already have.

You can try all of it free for 14 days. No credit card is needed: go to {{sol_website}} and choose "Start 14-day free trial".

If you would rather see it first, call us at {{sol_phone}} or write to {{sol_email}}, and we will show you the program on a short call, in English or Spanish.

We wish you a great first year.

Sincerely,

{{sender_name}}
{{sol_company}}$b$),
('Primera carta: bienvenida', 'first_contact', 'es', $b$Estimado(a) {{contact}}:

Felicidades por la apertura de {{company}}. Comenzar un negocio nuevo es mucho trabajo, y nos gustaría hacerle más fácil la parte del mostrador.

Sol Jewelry Suite es un programa hecho para joyerías y casas de empeño, creado por personas que tienen una en Tampa. Desde una sola pantalla su tienda puede cobrar ventas y apartados, llevar cada pieza del inventario con sus fotos y etiquetas, recibir reparaciones y seguir cada una hasta la entrega y, para casas de empeño en Florida, escribir las boletas de empeño como lo pide la ley del estado. Funciona en español y en inglés, en el navegador de la computadora que usted ya tiene.

Puede probarlo todo gratis durante 14 días. No hace falta tarjeta de crédito: entre en {{sol_website}} y elija "Start 14-day free trial".

Si prefiere verlo primero, llámenos al {{sol_phone}} o escríbanos a {{sol_email}} y le mostramos el programa en una llamada corta, en español o en inglés.

Le deseamos un excelente primer año.

Atentamente,

{{sender_name}}
{{sol_company}}$b$),
('Follow-up: second letter', 'follow_up', 'en', $b$Dear {{contact}},

A few weeks ago we wrote to {{company}} about Sol Jewelry Suite, the program for jewelry stores and pawn shops. We are writing once more in case that letter did not reach the right hands.

Most stores that call us are keeping sales, layaways, repairs and inventory in different places: a notebook, a spreadsheet, an older program. Sol keeps them together, in English and Spanish, so anyone at the counter can find a customer, a piece or a repair in a few seconds.

The 14-day free trial is still open to you, with no credit card: {{sol_website}}. If you prefer to talk to a person first, our number is {{sol_phone}} and our email is {{sol_email}}.

If this is not for you, there is nothing you need to do, and we will not keep writing.

Sincerely,

{{sender_name}}
{{sol_company}}$b$),
('Seguimiento: segunda carta', 'follow_up', 'es', $b$Estimado(a) {{contact}}:

Hace unas semanas le escribimos a {{company}} sobre Sol Jewelry Suite, el programa para joyerías y casas de empeño. Le escribimos una vez más por si aquella carta no llegó a las manos correctas.

La mayoría de las tiendas que nos llaman llevan las ventas, los apartados, las reparaciones y el inventario en lugares distintos: una libreta, una hoja de cálculo, un programa antiguo. Sol los reúne, en español y en inglés, para que cualquiera en el mostrador encuentre a un cliente, una pieza o una reparación en unos segundos.

La prueba gratis de 14 días sigue abierta para usted, sin tarjeta de crédito: {{sol_website}}. Si prefiere hablar primero con una persona, nuestro teléfono es {{sol_phone}} y nuestro correo es {{sol_email}}.

Si esto no es para usted, no tiene que hacer nada, y no le seguiremos escribiendo.

Atentamente,

{{sender_name}}
{{sol_company}}$b$),
('Promotion: Promotional 2027', 'promotion', 'en', $b$Dear {{contact}},

We are writing to {{company}} about {{promo_name}}, our offer for stores that are just getting started with us.

The first {{promo_per_state}} stores in each state that join by {{promo_until}} pay a promotional price, up to half off the regular price, for their first {{promo_months}} months. A store keeps that price for as long as it stays subscribed by leaving us two honest reviews: one on Capterra and one on our website. Any honest review counts, good or bad.

Sol Jewelry Suite is the program for jewelry stores and pawn shops: sales and layaways, inventory with photos and tags, repairs, and pawn for shops in Florida, in English and Spanish. The plans and their prices are at {{sol_website}}.

Every plan starts with a 14-day free trial, with no credit card. To take one of the {{promo_per_state}} places in your state, start the trial at {{sol_website}} or call us at {{sol_phone}}.

Sincerely,

{{sender_name}}
{{sol_company}}$b$),
('Promoción: Promotional 2027', 'promotion', 'es', $b$Estimado(a) {{contact}}:

Le escribimos a {{company}} sobre {{promo_name}}, nuestra oferta para las tiendas que comienzan con nosotros.

Las primeras {{promo_per_state}} tiendas de cada estado que se unan antes del {{promo_until}} pagan un precio promocional, hasta la mitad del precio normal, durante sus primeros {{promo_months}} meses. La tienda conserva ese precio mientras siga suscrita si nos deja dos reseñas honestas: una en Capterra y una en nuestro sitio web. Cualquier reseña honesta cuenta, buena o mala.

Sol Jewelry Suite es el programa para joyerías y casas de empeño: ventas y apartados, inventario con fotos y etiquetas, reparaciones, y empeños para tiendas en Florida, en español y en inglés. Los planes y sus precios están en {{sol_website}}.

Todos los planes comienzan con una prueba gratis de 14 días, sin tarjeta de crédito. Para ocupar uno de los {{promo_per_state}} lugares de su estado, comience la prueba en {{sol_website}} o llámenos al {{sol_phone}}.

Atentamente,

{{sender_name}}
{{sol_company}}$b$)
) AS v(name, kind, language, body)
WHERE NOT EXISTS (SELECT 1 FROM public.crm_letter_templates);

NOTIFY pgrst, 'reload schema';

SELECT name, kind, language, length(body) AS chars FROM public.crm_letter_templates ORDER BY kind, language;
