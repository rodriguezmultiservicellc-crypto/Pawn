-- 0194 — The POS page is now Sessions, with its own menu link (Eddy,
-- 2026-12-04: "change the page to be called sessions … move it from the pos
-- in the side menu and make its own session link").
--
-- The POS group's own row was the link '/pos'; it is now the heading '#pos'
-- (like '#pawns'), and '/sessions' is a top-level link. A store or store type
-- whose saved menu names '/pos' (layout block, label, or an unticked link)
-- gets the new key, so its POS group keeps its place, its label and its
-- hidden state. '/pos/…' children are not touched (the quote after /pos).
-- Display only (rule 52) — no permission, no RLS.

UPDATE tenants
   SET menu_layout = replace(menu_layout::text, '"/pos"', '"#pos"')::jsonb
 WHERE menu_layout::text LIKE '%"/pos"%';

UPDATE tenants
   SET menu_hidden_links = array_replace(menu_hidden_links, '/pos', '#pos')
 WHERE '/pos' = ANY(menu_hidden_links);

UPDATE store_types
   SET menu_layout = replace(menu_layout::text, '"/pos"', '"#pos"')::jsonb
 WHERE menu_layout::text LIKE '%"/pos"%';

UPDATE store_types
   SET menu_hidden_links = array_replace(menu_hidden_links, '/pos', '#pos')
 WHERE '/pos' = ANY(menu_hidden_links);
