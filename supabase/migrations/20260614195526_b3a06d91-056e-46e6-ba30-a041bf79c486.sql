
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS price_list_id uuid REFERENCES public.price_lists(id) ON DELETE SET NULL;

GRANT SELECT ON public.price_lists TO anon;

DROP POLICY IF EXISTS "Public can view price lists" ON public.price_lists;
CREATE POLICY "Public can view price lists"
  ON public.price_lists FOR SELECT TO anon
  USING (true);
