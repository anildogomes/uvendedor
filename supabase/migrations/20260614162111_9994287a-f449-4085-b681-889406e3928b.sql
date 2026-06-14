
-- Expandir quotes
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS number int,
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS price_list_id uuid REFERENCES public.price_lists(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS discount numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS installments int NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS interval_days int NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS valid_until date;

ALTER TABLE public.quotes ALTER COLUMN status SET DEFAULT 'DRAFT';
UPDATE public.quotes SET status='DRAFT' WHERE status IS NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_status_check') THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_status_check
      CHECK (status IN ('DRAFT','SENT','APPROVED','REJECTED','CONVERTED','CANCELED'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS quotes_company_number_uidx
  ON public.quotes(company_id, number) WHERE number IS NOT NULL;

-- Expandir quote_items (subtotal como coluna gerada)
ALTER TABLE public.quote_items
  ADD COLUMN IF NOT EXISTS product_name text,
  ADD COLUMN IF NOT EXISTS product_sku text;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='quote_items' AND column_name='subtotal'
  ) THEN
    ALTER TABLE public.quote_items
      ADD COLUMN subtotal numeric(12,2) GENERATED ALWAYS AS (quantity * price) STORED;
  END IF;
END $$;

-- RPC numeração sequencial
CREATE OR REPLACE FUNCTION public.next_quote_number(_company uuid)
RETURNS int
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(MAX(number),0) + 1 FROM public.quotes WHERE company_id = _company;
$$;

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_items TO authenticated;
GRANT ALL ON public.quotes TO service_role;
GRANT ALL ON public.quote_items TO service_role;
GRANT EXECUTE ON FUNCTION public.next_quote_number(uuid) TO authenticated;

-- RLS
ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "quotes_select" ON public.quotes;
DROP POLICY IF EXISTS "quotes_insert" ON public.quotes;
DROP POLICY IF EXISTS "quotes_update" ON public.quotes;
DROP POLICY IF EXISTS "quotes_delete" ON public.quotes;

CREATE POLICY "quotes_select" ON public.quotes FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));
CREATE POLICY "quotes_insert" ON public.quotes FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));
CREATE POLICY "quotes_update" ON public.quotes FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id)) WITH CHECK (public.is_member_of(company_id));
CREATE POLICY "quotes_delete" ON public.quotes FOR DELETE TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role));

DROP POLICY IF EXISTS "quote_items_select" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_insert" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_update" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_delete" ON public.quote_items;

CREATE POLICY "quote_items_select" ON public.quote_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_insert" ON public.quote_items FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_update" ON public.quote_items FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id AND public.is_member_of(q.company_id)));
CREATE POLICY "quote_items_delete" ON public.quote_items FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id AND public.is_member_of(q.company_id)));
