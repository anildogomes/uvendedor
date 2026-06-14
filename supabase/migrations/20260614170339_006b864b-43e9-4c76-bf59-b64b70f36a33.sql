
-- Orders
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  seller_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  number integer,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name text,
  price_list_id uuid REFERENCES public.price_lists(id) ON DELETE SET NULL,
  quote_id uuid REFERENCES public.quotes(id) ON DELETE SET NULL,
  discount numeric NOT NULL DEFAULT 0,
  installments integer NOT NULL DEFAULT 1,
  interval_days integer NOT NULL DEFAULT 30,
  total numeric,
  status text NOT NULL DEFAULT 'OPEN',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_company_created_idx ON public.orders(company_id, created_at DESC);
CREATE INDEX orders_company_status_idx ON public.orders(company_id, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

CREATE POLICY "orders_select_member" ON public.orders FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));
CREATE POLICY "orders_insert_member" ON public.orders FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id));
CREATE POLICY "orders_update_member" ON public.orders FOR UPDATE TO authenticated
  USING (public.is_member_of(company_id)) WITH CHECK (public.is_member_of(company_id));
CREATE POLICY "orders_delete_member" ON public.orders FOR DELETE TO authenticated
  USING (public.is_member_of(company_id));

CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Order items
CREATE TABLE public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  product_sku text,
  quantity integer NOT NULL CHECK (quantity > 0),
  price numeric NOT NULL CHECK (price >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_items_order_idx ON public.order_items(order_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_items TO authenticated;
GRANT ALL ON public.order_items TO service_role;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "order_items_select_member" ON public.order_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.is_member_of(o.company_id)));
CREATE POLICY "order_items_insert_member" ON public.order_items FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.is_member_of(o.company_id)));
CREATE POLICY "order_items_update_member" ON public.order_items FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.is_member_of(o.company_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.is_member_of(o.company_id)));
CREATE POLICY "order_items_delete_member" ON public.order_items FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND public.is_member_of(o.company_id)));

CREATE OR REPLACE FUNCTION public.next_order_number(_company uuid)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(MAX(number),0) + 1 FROM public.orders WHERE company_id = _company;
$$;
