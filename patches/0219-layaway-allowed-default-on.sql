-- 0219: a NEW inventory piece is "Layaway OK" unless the clerk unticks it
-- (Eddy, 2026-12-09: "when adding new items default true layaway ok").
-- Every writer that does not set it (Receiving, Add to inventory, buys,
-- forfeits, imports) now gets TRUE; New item's box starts ticked. Pieces
-- already in stock keep what they have — nothing is rewritten.
ALTER TABLE inventory_items ALTER COLUMN layaway_allowed SET DEFAULT TRUE;
COMMENT ON COLUMN inventory_items.layaway_allowed IS
  'May go on layaway (live sale → layaway, patches/0170). New pieces default TRUE (patches/0219).';
