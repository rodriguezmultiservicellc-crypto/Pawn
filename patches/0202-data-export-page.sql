-- 0202 — One page of one shop's rows of one table, for the data export
-- (patches/0201). Tables differ in their key columns, so the API cannot page
-- them all the same way; this orders each by its own PRIMARY KEY (stable: no
-- row read twice or skipped between pages), else by ctid.
--
-- Only a table data_export_tables() lists (public, has tenant_id) — the name
-- is checked against it before it is quoted into the query. service_role
-- only (rule 53).

CREATE OR REPLACE FUNCTION public.data_export_page(p_table TEXT, p_tenant_id UUID, p_offset INT, p_limit INT)
RETURNS SETOF JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_order TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM data_export_tables() d WHERE d.table_name = p_table) THEN
    RAISE EXCEPTION 'data_export_table_not_allowed';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 5000 OR p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'data_export_bad_page';
  END IF;

  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY array_position(i.indkey, a.attnum))
    INTO v_order
    FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
   WHERE i.indrelid = format('public.%I', p_table)::regclass AND i.indisprimary;

  RETURN QUERY EXECUTE format(
    'SELECT to_jsonb(t) FROM public.%I t WHERE t.tenant_id = $1 ORDER BY %s OFFSET $2 LIMIT $3',
    p_table, COALESCE(v_order, 'ctid')
  ) USING p_tenant_id, p_offset, p_limit;
END $$;

REVOKE ALL ON FUNCTION public.data_export_page(TEXT, UUID, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.data_export_page(TEXT, UUID, INT, INT) TO service_role;
