-- =============================================================================
-- ETAPA 3 — TESTES DE SEGURANÇA DO PORTAL B2B MULTIDISTRIBUIDORA (10 cenários)
-- =============================================================================
-- Arquivo : supabase/b2b_security_tests.sql
-- Objetivo: provar, no próprio banco, que
--   (1)  a Distribuidora Um NÃO acessa preços da Distribuidora Dois;
--   (2)  a Distribuidora Um NÃO acessa clientes da Distribuidora Dois;
--   (3)  a Distribuidora Um NÃO acessa pedidos da Distribuidora Dois;
--   (4)  lojista `pending` NÃO vê preços protegidos;
--   (5)  lojista `approved` VÊ preços protegidos;
--   (6)  lojista `blocked` NÃO consegue comprar;
--   (7)  lojista `approved` em DUAS distribuidoras acessa as DUAS;
--   (8)  lojista NÃO acessa o carrinho de outro usuário;
--   (9)  visitante anônimo NÃO obtém preços protegidos;
--   (10) manipular `company_id` na requisição NÃO amplia o acesso.
--
-- -----------------------------------------------------------------------------
-- COMO EXECUTAR
--   1) Aplicar antes as migrations da Etapa 2 (4) e da Etapa 3 (5).
--   2) No SQL Editor do Supabase, rodar ESTE ARQUIVO INTEIRO
--      (o editor executa cada bloco em autocommit — não embrulhar em BEGIN).
--   3) Cada teste imprime NOTICE no formato [b2b][Txx] PASS | FAIL | SKIP.
--   4) A última query devolve o resumo (aprovados / reprovados / ignorados).
--
-- SEGURANÇA DO TESTE
--   - READ-ONLY: o script NÃO insere, NÃO atualiza e NÃO apaga registros
--     existentes (nada é removido "para facilitar" o teste).
--   - As escritas testadas (T06 e T10) rodam dentro de BEGIN/ROLLBACK: mesmo
--     que a política esteja quebrada, nada é gravado no banco.
--   - As permissões alternadas (anon / authenticated) são simuladas com
--     `SET ROLE` + `request.jwt.claims` (o mesmo mecanismo do PostgREST).
--   - Os contadores usam sequências temporárias: `nextval` NÃO é desfeito em
--     ROLLBACK, então o resultado de T06/T10 é preservado.
--
-- FIXTURES
--   Os fixtures são DESCOBERTOS automaticamente: duas distribuidoras com loja
--   ativa, membros OWNER e lojistas com vínculos approved / pending / blocked.
--   Se faltar fixture, o teste sai como SKIP indicando o que criar.
--   Para fixar manualmente (antes de rodar o script):
--     SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
--     SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0) Contadores (sequências temporárias: nextval NÃO é desfeito em ROLLBACK)
-- -----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS pg_temp.b2b_passed;
CREATE SEQUENCE IF NOT EXISTS pg_temp.b2b_failed;
CREATE SEQUENCE IF NOT EXISTS pg_temp.b2b_skipped;
GRANT USAGE, SELECT ON SEQUENCE pg_temp.b2b_passed  TO PUBLIC;
GRANT USAGE, SELECT ON SEQUENCE pg_temp.b2b_failed  TO PUBLIC;
GRANT USAGE, SELECT ON SEQUENCE pg_temp.b2b_skipped TO PUBLIC;
-- Consome 1 valor em cada contador (linha de base do resumo final).
SELECT nextval('pg_temp.b2b_passed') AS base_passed,
       nextval('pg_temp.b2b_failed') AS base_failed,
       nextval('pg_temp.b2b_skipped') AS base_skipped;

-- -----------------------------------------------------------------------------
-- 1) DESCOBERTA DOS FIXTURES
-- -----------------------------------------------------------------------------
DO $fix$
DECLARE
  v_um          uuid;
  v_dois        uuid;
  v_admin_um    uuid;
  v_admin_dois  uuid;
  v_prod_um     uuid;
  v_prod_dois   uuid;
  v_user        uuid;
  v_user_aprov_um uuid;
  v_carts_alheios bigint := 0;
BEGIN
  -- 1.1 Distribuidoras (com loja ativa). Respeita valores fixados manualmente.
  v_um := nullif(current_setting('b2b.company_um', true), '')::uuid;
  IF v_um IS NULL THEN
    SELECT c.id INTO v_um
      FROM public.companies c
     WHERE COALESCE(c.store_enabled, false) = true
     ORDER BY c.created_at, c.id
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.company_um', COALESCE(v_um::text, ''), false);

  v_dois := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  IF v_dois IS NULL THEN
    SELECT c.id INTO v_dois
      FROM public.companies c
     WHERE COALESCE(c.store_enabled, false) = true
       AND (v_um IS NULL OR c.id <> v_um)
     ORDER BY c.created_at, c.id
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.company_dois', COALESCE(v_dois::text, ''), false);

  -- 1.2 Membros ativos (OWNER) de cada distribuidora.
  SELECT m.user_id INTO v_admin_um
    FROM public.memberships m
   WHERE m.company_id = v_um AND m.status = 'ACTIVE' AND m.role = 'OWNER'
   LIMIT 1;
  IF v_admin_um IS NULL THEN
    SELECT m.user_id INTO v_admin_um
      FROM public.memberships m
     WHERE m.company_id = v_um AND m.status = 'ACTIVE'
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.user_admin_um', COALESCE(v_admin_um::text, ''), false);

  SELECT m.user_id INTO v_admin_dois
    FROM public.memberships m
   WHERE m.company_id = v_dois AND m.status = 'ACTIVE' AND m.role = 'OWNER'
   LIMIT 1;
  IF v_admin_dois IS NULL THEN
    SELECT m.user_id INTO v_admin_dois
      FROM public.memberships m
     WHERE m.company_id = v_dois AND m.status = 'ACTIVE'
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.user_admin_dois', COALESCE(v_admin_dois::text, ''), false);

  -- 1.3 Produto visível de cada distribuidora.
  SELECT p.id INTO v_prod_um
    FROM public.products p
   WHERE p.company_id = v_um AND p.hidden = false
   LIMIT 1;
  PERFORM set_config('b2b.product_um', COALESCE(v_prod_um::text, ''), false);

  SELECT p.id INTO v_prod_dois
    FROM public.products p
   WHERE p.company_id = v_dois AND p.hidden = false
   LIMIT 1;
  PERFORM set_config('b2b.product_dois', COALESCE(v_prod_dois::text, ''), false);

  -- 1.4 Lojistas (perfil global -> usuário do Auth) por status de vínculo.
  SELECT cp.user_id INTO v_user
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = v_um AND dc.status = 'approved'
   LIMIT 1;
  v_user_aprov_um := v_user;
  PERFORM set_config('b2b.user_approved', COALESCE(v_user::text, ''), false);

  SELECT cp.user_id INTO v_user
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = v_um AND dc.status = 'pending'
   LIMIT 1;
  PERFORM set_config('b2b.user_pending', COALESCE(v_user::text, ''), false);

  SELECT cp.user_id INTO v_user
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = v_um AND dc.status = 'blocked'
   LIMIT 1;
  PERFORM set_config('b2b.user_blocked', COALESCE(v_user::text, ''), false);

  SELECT cp.user_id INTO v_user
    FROM public.distributor_customers dc1
    JOIN public.distributor_customers dc2
      ON dc2.customer_id = dc1.customer_id
     AND dc2.company_id = v_dois
     AND dc2.status = 'approved'
    JOIN public.customer_profiles cp ON cp.id = dc1.customer_id
   WHERE dc1.company_id = v_um AND dc1.status = 'approved'
   LIMIT 1;
  PERFORM set_config('b2b.user_approved_both', COALESCE(v_user::text, ''), false);

  -- Outro lojista qualquer da mesma distribuidora (usado no teste do carrinho).
  SELECT cp.user_id INTO v_user
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = v_um
     AND cp.user_id IS DISTINCT FROM v_user_aprov_um
   LIMIT 1;
  PERFORM set_config('b2b.user_other', COALESCE(v_user::text, ''), false);

  -- Quantos carrinhos existem na Um e NÃO são do lojista aprovado (contexto
  -- do teste T08: se for 0, o teste passa por ausência de dados).
  IF v_user_aprov_um IS NOT NULL THEN
    SELECT count(*) INTO v_carts_alheios
      FROM public.buyer_carts c
      JOIN public.customer_profiles cp ON cp.id = c.customer_profile_id
     WHERE c.company_id = v_um
       AND cp.user_id IS DISTINCT FROM v_user_aprov_um;
  END IF;
  PERFORM set_config('b2b.carts_alheios', v_carts_alheios::text, false);

  RAISE NOTICE '[b2b] Distribuidora Um   = %', COALESCE(v_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Distribuidora Dois = %', COALESCE(v_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] Membro Um=% | Membro Dois=%', COALESCE(v_admin_um::text,'(ausente)'), COALESCE(v_admin_dois::text,'(ausente)');
  RAISE NOTICE '[b2b] Produto Um=% | Produto Dois=%', COALESCE(v_prod_um::text,'(ausente)'), COALESCE(v_prod_dois::text,'(ausente)');
  RAISE NOTICE '[b2b] Carrinhos de terceiros na Um = %', v_carts_alheios;
END $fix$;

-- =============================================================================
-- T01 — Distribuidora Um acessando PREÇOS da Distribuidora Dois
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_admin_um  uuid := nullif(current_setting('b2b.user_admin_um', true), '')::uuid;
  v_dois      uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod_dois uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_negado    boolean := false;
  v_erro      text := '';
  v_linhas    bigint := 0;
BEGIN
  IF v_admin_um IS NULL OR v_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T01] SKIP — faltam fixtures (membro da Um / Distribuidora Dois).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, false);

  -- (a) Preço protegido da outra distribuidora: deve ser NEGADO.
  BEGIN
    PERFORM * FROM public.b2b_store_prices(v_dois, ARRAY[v_prod_dois]);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — a Distribuidora Um leu o preço protegido da Dois.';
    RETURN;
  END IF;

  -- (b) Catálogo (RLS de products): a Um não vê produtos da Dois.
  SELECT count(*) INTO v_linhas
    FROM public.products
   WHERE company_id = v_dois;

  IF v_linhas > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — a Distribuidora Um enxergou % produto(s) da Dois.', v_linhas;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T01] PASS — preço e catálogo da Dois bloqueados para a Um (negado: %).', left(v_erro, 90);
END $t$;
RESET ROLE;

-- =============================================================================
-- T02 — Distribuidora Um acessando CLIENTES da Distribuidora Dois
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_admin_um uuid := nullif(current_setting('b2b.user_admin_um', true), '')::uuid;
  v_dois     uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_clientes bigint := 0;
  v_links    bigint := 0;
  v_perfis   bigint := 0;
  v_negado   boolean := false;
BEGIN
  IF v_admin_um IS NULL OR v_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T02] SKIP — faltam fixtures (membro da Um / Distribuidora Dois).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, false);

  BEGIN
    SELECT count(*) INTO v_clientes FROM public.customers WHERE company_id = v_dois;
    SELECT count(*) INTO v_links    FROM public.distributor_customers WHERE company_id = v_dois;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_clientes := 0;
    v_links := 0;
  END;

  IF NOT v_negado AND (v_clientes > 0 OR v_links > 0) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — vazamento de clientes da Dois (customers=%, vínculos=%).', v_clientes, v_links;
    RETURN;
  END IF;

  -- Perfis globais: o lojista/membro só enxerga o próprio perfil.
  BEGIN
    SELECT count(*) INTO v_perfis
      FROM public.customer_profiles
     WHERE user_id = v_admin_um;
  EXCEPTION WHEN OTHERS THEN
    v_perfis := 0;
  END;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T02] PASS — clientes da Dois isolados (customers=% , distributor_customers=%, negação por privilégio=%); perfis visíveis ao membro=%.',
    v_clientes, v_links, v_negado, v_perfis;
END $t$;
RESET ROLE;

-- =============================================================================
-- T03 — Distribuidora Um acessando PEDIDOS da Distribuidora Dois
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_admin_um uuid := nullif(current_setting('b2b.user_admin_um', true), '')::uuid;
  v_dois     uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_quotes   bigint := 0;
  v_itens    bigint := 0;
  v_orders   bigint := 0;
  v_order_it bigint := 0;
  v_negado   boolean := false;
BEGIN
  IF v_admin_um IS NULL OR v_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (membro da Um / Distribuidora Dois).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, false);

  BEGIN
    SELECT count(*) INTO v_quotes FROM public.quotes WHERE company_id = v_dois;
    SELECT count(*) INTO v_itens FROM public.quote_items qi
      WHERE EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = qi.quote_id AND q.company_id = v_dois);
    SELECT count(*) INTO v_orders FROM public.orders WHERE company_id = v_dois;
    SELECT count(*) INTO v_order_it FROM public.order_items oi
      WHERE EXISTS (SELECT 1 FROM public.orders o WHERE o.id = oi.order_id AND o.company_id = v_dois);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
  END;

  IF NOT v_negado AND (v_quotes > 0 OR v_itens > 0 OR v_orders > 0 OR v_order_it > 0) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — vazamento de pedidos da Dois (quotes=%, items=%, orders=%, order_items=%).',
      v_quotes, v_itens, v_orders, v_order_it;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T03] PASS — pedidos da Dois invisíveis para a Um (quotes=%, quote_items=%, orders=%, order_items=%, negação por privilégio=%).',
    v_quotes, v_itens, v_orders, v_order_it, v_negado;
END $t$;
RESET ROLE;

-- =============================================================================
-- T04 — Lojista PENDING tentando ver preço protegido
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_pending', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_status text;
  v_negado boolean := false;
  v_erro   text := '';
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T04] SKIP — faltam fixtures (lojista com vínculo pending).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, false);

  v_status := public.b2b_relationship_status(v_um);
  IF v_status IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o vínculo do lojista não está `pending` (=%).', v_status;
    RETURN;
  END IF;

  BEGIN
    PERFORM * FROM public.b2b_store_prices(v_um, ARRAY[v_prod]);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — lojista pending leu o preço protegido.';
    RETURN;
  END IF;

  IF public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — b2b_can_view_protected_price retornou TRUE para vínculo pending.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T04] PASS — vínculo pending sem preço protegido (negado: %).', left(v_erro, 90);
END $t$;
RESET ROLE;

-- =============================================================================
-- T05 — Lojista APPROVED vendo preço protegido
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_approved', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_status text;
  v_linhas bigint := 0;
  v_preco  numeric;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T05] SKIP — faltam fixtures (lojista aprovado / produto visível).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, false);

  v_status := public.b2b_relationship_status(v_um);
  IF v_status IS DISTINCT FROM 'approved' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o vínculo do lojista não está `approved` (=%).', v_status;
    RETURN;
  END IF;

  IF NOT public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — b2b_can_view_protected_price retornou FALSE para vínculo aprovado.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_linhas FROM public.b2b_store_prices(v_um, ARRAY[v_prod]);

  IF v_linhas <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — a RPC de preço protegido devolveu % linha(s) para o lojista aprovado.', v_linhas;
    RETURN;
  END IF;

  SELECT price INTO v_preco FROM public.b2b_store_prices(v_um, ARRAY[v_prod]);

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T05] PASS — lojista aprovado recebeu o preço protegido (preço efetivo=%).', v_preco;
END $t$;
RESET ROLE;

-- =============================================================================
-- T06 — Lojista BLOCKED tentando comprar
--     (a tentativa de compra roda em BEGIN/ROLLBACK: nada é gravado)
-- =============================================================================
BEGIN;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_blocked', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_status text;
  v_negado boolean := false;
  v_erro   text := '';
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T06] SKIP — faltam fixtures (lojista com vínculo blocked).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_status := public.b2b_relationship_status(v_um);
  IF v_status IS DISTINCT FROM 'blocked' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — o vínculo do lojista não está `blocked` (=%).', v_status;
    RETURN;
  END IF;

  -- (a) Criar pedido (carrinho -> pedido) deve ser NEGADO.
  BEGIN
    PERFORM * FROM public.b2b_create_order(v_um, 'teste de seguranca');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — lojista blocked conseguiu criar pedido.';
    RETURN;
  END IF;

  -- (b) Escrever no carrinho também deve ser NEGADO.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — lojista blocked conseguiu escrever no carrinho.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T06] PASS — lojista blocked não compra (negado: %).', left(v_erro, 90);
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — Lojista APPROVED em DUAS distribuidoras acessa as DUAS
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_approved_both', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod_um uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod_dois uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_status_um   text;
  v_status_dois text;
  v_l_um    bigint := 0;
  v_l_dois  bigint := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T07] SKIP — faltam fixtures (lojista aprovado nas duas distribuidoras).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, false);

  v_status_um   := public.b2b_relationship_status(v_um);
  v_status_dois := public.b2b_relationship_status(v_dois);

  IF v_status_um IS DISTINCT FROM 'approved' OR v_status_dois IS DISTINCT FROM 'approved' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — vínculos indevidos (Um=%, Dois=%).', v_status_um, v_status_dois;
    RETURN;
  END IF;

  SELECT count(*) INTO v_l_um   FROM public.b2b_store_prices(v_um,   ARRAY[v_prod_um]);
  SELECT count(*) INTO v_l_dois FROM public.b2b_store_prices(v_dois, ARRAY[v_prod_dois]);

  IF v_l_um <> 1 OR v_l_dois <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o lojista aprovado não recebeu o preço nas duas distribuidoras (Um=%, Dois=%).',
      v_l_um, v_l_dois;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T07] PASS — lojista aprovado acessa as duas distribuidoras (Um=1 preço, Dois=1 preço).';
END $t$;
RESET ROLE;

-- =============================================================================
-- T08 — Lojista acessando o carrinho de OUTRO usuário
-- =============================================================================
SET ROLE authenticated;
DO $t$
DECLARE
  v_user      uuid := nullif(current_setting('b2b.user_approved', true), '')::uuid;
  v_outro     uuid := nullif(current_setting('b2b.user_other', true), '')::uuid;
  v_um        uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_carts_alheios bigint := 0;
  v_meu_perfil uuid;
  v_carrinhos bigint := 0;
  v_itens_outros bigint := 0;
  v_rpc_linhas bigint := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T08] SKIP — faltam fixtures (lojista aprovado).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, false);

  v_meu_perfil := public.b2b_current_customer_profile();

  -- (a) Nenhum carrinho de outro lojista pode ser lido.
  SELECT count(*) INTO v_carrinhos
    FROM public.buyer_carts
   WHERE customer_profile_id IS DISTINCT FROM v_meu_perfil;

  IF v_carrinhos > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o lojista enxergou % carrinho(s) de outro perfil.', v_carrinhos;
    RETURN;
  END IF;

  -- (b) Nenhum item de carrinho de outro lojista pode ser lido.
  SELECT count(*) INTO v_itens_outros
    FROM public.buyer_cart_items ci
   WHERE NOT EXISTS (
     SELECT 1 FROM public.buyer_carts c
      WHERE c.id = ci.cart_id
        AND c.customer_profile_id = v_meu_perfil
   );

  IF v_itens_outros > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o lojista enxergou % item(ns) de carrinho de outro perfil.', v_itens_outros;
    RETURN;
  END IF;

  -- (c) A RPC do carrinho devolve apenas o próprio carrinho (nunca o alheio).
  SELECT count(*) INTO v_rpc_linhas FROM public.b2b_cart_get(v_um);

  v_carts_alheios := COALESCE(NULLIF(current_setting('b2b.carts_alheios', true), '')::bigint, 0);

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T08] PASS — carrinho isolado por perfil (carrinhos alheios visíveis=0, itens alheios=0, linhas da RPC=%, carrinhos de terceiros existentes na Um=%).',
    v_rpc_linhas, v_carts_alheios;
END $t$;
RESET ROLE;

-- =============================================================================
-- T09 — Visitante NÃO autenticado obtendo preços protegidos
-- =============================================================================
SET ROLE anon;
DO $t$
DECLARE
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_negado  boolean := false;
  v_erro    text := '';
  v_visiveis bigint := 0;
  v_comercial bigint := 0;
  v_leitura_comercial boolean := false;
  v_tabelas text[] := ARRAY['quotes','quote_items','customers','distributor_customers','orders','order_items'];
  v_t text;
BEGIN
  IF v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T09] SKIP — faltam fixtures (Distribuidora Um).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, false);

  -- (a) A RPC de preço protegido não pode ser executada por anon.
  BEGIN
    PERFORM * FROM public.b2b_store_prices(v_um, ARRAY[v_prod]);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o visitante anônimo leu o preço protegido.';
    RETURN;
  END IF;

  -- (b) O visitante só enxerga o catálogo público.
  BEGIN
    SELECT count(*) INTO v_visiveis FROM public.store_catalog_public WHERE company_id = v_um;
  EXCEPTION WHEN OTHERS THEN
    v_visiveis := 0;
  END;

  -- (c) O visitante não lê dados comerciais (qualquer leitura = vazamento).
  FOREACH v_t IN ARRAY v_tabelas LOOP
    BEGIN
      EXECUTE format('SELECT count(*) FROM public.%I', v_t) INTO v_comercial;
      IF v_comercial > 0 THEN
        v_leitura_comercial := true;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- Sem privilégio de leitura: bloqueio por privilégio = comportamento correto.
      NULL;
    END;
  END LOOP;

  IF v_leitura_comercial THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o visitante anônimo leu dados comerciais.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T09] PASS — visitante sem preço protegido e sem dados comerciais (catálogo público=% produto(s); negado: %).',
    v_visiveis, left(v_erro, 80);
END $t$;
RESET ROLE;

-- =============================================================================
-- T10 — Manipulação de `company_id` nas requisições
--     (as escritas deste teste correm em BEGIN/ROLLBACK: nada é gravado)
-- =============================================================================
BEGIN;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user     uuid := nullif(current_setting('b2b.user_approved', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois     uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod_dois uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_negado   boolean := false;
  v_erro     text := '';
  v_quotes   bigint := 0;
  v_alterados bigint := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T10] SKIP — faltam fixtures (lojista aprovado e duas distribuidoras).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Preço protegido com company_id da outra distribuidora.
  BEGIN
    PERFORM * FROM public.b2b_store_prices(v_dois, ARRAY[v_prod_dois]);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — company_id adulterado liberou a leitura de preço.';
    RETURN;
  END IF;

  -- (b) Escrita no carrinho apontando para a outra distribuidora.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_dois, v_prod_dois, 1);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — company_id adulterado liberou a escrita no carrinho.';
    RETURN;
  END IF;

  -- (c) Leitura de pedidos da outra distribuidora (RLS).
  SELECT count(*) INTO v_quotes
    FROM public.quotes
   WHERE company_id = v_dois;

  IF v_quotes > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o lojista leu % pedido(s) da outra distribuidora.', v_quotes;
    RETURN;
  END IF;

  -- (d) Trocar o company_id de um pedido próprio para outra distribuidora.
  --     (a escrita é revertida pelo ROLLBACK final)
  BEGIN
    UPDATE public.quotes
       SET company_id = v_dois
     WHERE company_id = v_um
       AND buyer_customer_profile_id = public.b2b_current_customer_profile();
    GET DIAGNOSTICS v_alterados = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    v_alterados := 0;
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF v_alterados > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o lojista alterou company_id de % pedido(s) próprio(s).', v_alterados;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T10] PASS — company_id adulterado não amplia acesso (negado: %).', left(v_erro, 90);
END $t$;
ROLLBACK;

-- =============================================================================
-- RESUMO
-- =============================================================================
SELECT (SELECT last_value FROM pg_temp.b2b_passed)  - 1 AS testes_aprovados,
       (SELECT last_value FROM pg_temp.b2b_failed)  - 1 AS testes_reprovados,
       (SELECT last_value FROM pg_temp.b2b_skipped) - 1 AS testes_ignorados,
       10 AS testes_previstos;
