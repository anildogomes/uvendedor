-- =============================================================================
-- ETAPA 3 (4/4) — Seguranca, RLS e isolamento comercial multdistribuidora
-- RLS de pedidos (quotes/quote_items) e da tabela orders/order_items.
--
-- Regras aplicadas:
--   - A distribuidora enxerga somente os pedidos da propria empresa.
--   - O lojista enxerga somente os proprios pedidos (buyer_customer_profile_id)
--     e somente enquanto o vinculo estiver aprovado.
--   - Nenhum usuario anonimo (visitante) le pedidos, cotacoes ou clientes.
--   - orders/order_items (tabela dormante, usada apenas pelo backend) recebem
--     um conjunto completo e estrito de politicas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Visitantes nao leem dados comerciais.
--    Remove politicas abertas (roles anon/public) das tabelas comerciais.
--    As politicas de equipe (authenticated) permanecem intactas.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN (
         'quotes', 'quote_items', 'customers', 'audit_log', 'memberships',
         'price_lists', 'products', 'product_demands'
       )
       AND cmd IN ('SELECT', 'ALL')
       AND (roles && ARRAY['anon', 'public']::name[])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 2) Pedidos (quotes): a equipe da distribuidora mantem o acesso atual
--    (politicas existentes) e o lojista passa a ver apenas os proprios
--    pedidos, enquanto o vinculo estiver aprovado.
-- -----------------------------------------------------------------------------
CREATE POLICY "b2b_lojista_le_os_proprios_pedidos"
  ON public.quotes FOR SELECT TO authenticated
  USING (
    buyer_customer_profile_id IS NOT NULL
    AND buyer_customer_profile_id = public.b2b_current_customer_profile()
    AND public.b2b_can_view_protected_price(company_id)
  );

CREATE POLICY "b2b_lojista_le_os_itens_dos_proprios_pedidos"
  ON public.quote_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.quotes q
       WHERE q.id = quote_id
         AND q.buyer_customer_profile_id IS NOT NULL
         AND q.buyer_customer_profile_id = public.b2b_current_customer_profile()
         AND public.b2b_can_view_protected_price(q.company_id)
    )
  );

-- -----------------------------------------------------------------------------
-- 3) orders / order_items: politicas estritas do zero.
--    A tabela nao e usada pelo aplicativo (0 registros) e passa a ser o
--    repositorio de pedidos B2B criados via RPC (b2b_create_order).
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT policyname, tablename
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename IN ('orders', 'order_items')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

CREATE POLICY "b2b_equipe_le_pedidos_da_propria_empresa"
  ON public.orders FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "b2b_lojista_le_os_proprios_pedidos_orders"
  ON public.orders FOR SELECT TO authenticated
  USING (
    buyer_customer_profile_id IS NOT NULL
    AND buyer_customer_profile_id = public.b2b_current_customer_profile()
    AND public.b2b_can_view_protected_price(company_id)
  );

CREATE POLICY "b2b_equipe_gerencia_pedidos_da_propria_empresa"
  ON public.orders FOR ALL TO authenticated
  USING (public.is_member_of(company_id))
  WITH CHECK (public.is_member_of(company_id));

CREATE POLICY "b2b_equipe_le_itens_dos_pedidos_da_empresa"
  ON public.order_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.orders o
       WHERE o.id = order_id
         AND (
           public.is_member_of(o.company_id)
           OR (
             o.buyer_customer_profile_id IS NOT NULL
             AND o.buyer_customer_profile_id = public.b2b_current_customer_profile()
             AND public.b2b_can_view_protected_price(o.company_id)
           )
         )
    )
  );

CREATE POLICY "b2b_equipe_gerencia_itens_dos_pedidos_da_empresa"
  ON public.order_items FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1
        FROM public.orders o
       WHERE o.id = order_id
         AND public.is_member_of(o.company_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
        FROM public.orders o
       WHERE o.id = order_id
         AND public.is_member_of(o.company_id)
    )
  );

REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_items TO authenticated;
GRANT ALL ON public.orders TO service_role;
GRANT ALL ON public.order_items TO service_role;

-- -----------------------------------------------------------------------------
-- 4) Verificacao das politicas exigidas pela Etapa 3.
--    Apenas NOTICE: nao altera nada, serve como diagnostico na aplicacao.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_expected text[] := ARRAY[
    'customer_profiles',
    'distributor_customers',
    'distributor_customer_status_history',
    'buyer_carts',
    'buyer_cart_items',
    'orders',
    'order_items'
  ];
  v_table text;
  v_count integer;
BEGIN
  FOREACH v_table IN ARRAY v_expected LOOP
    SELECT count(*) INTO v_count
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = v_table;

    IF v_count = 0 THEN
      RAISE NOTICE '[b2b] ATENCAO: a tabela % esta sem politicas RLS.', v_table;
    ELSE
      RAISE NOTICE '[b2b] % possui % politica(s) RLS.', v_table, v_count;
    END IF;
  END LOOP;
END $$;
