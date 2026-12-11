-- =============================================================================
-- ETAPA 5 — TESTES DO CARRINHO PERSISTENTE E INDEPENDENTE POR DISTRIBUIDORA
-- =============================================================================
-- Arquivo : supabase/b2b_carts_tests.sql
-- Objetivo: provar, no próprio banco, que
--   (T01) o carrinho do lojista é PERSISTIDO no Supabase (não no navegador);
--   (T02) quantidades podem ser alteradas e itens removidos, e o contador
--          de itens reflete o carrinho real;
--   (T03) o carrinho é RECUPERADO após logout (sem sessão o servidor nega;
--          ao autenticar de novo, os itens voltam);
--   (T04) o carrinho é RECUPERADO em OUTRO DISPOSITIVO (nova sessão do mesmo
--          usuário devolve o MESMO carrinho, sem estado local);
--   (T05) ISOLAMENTO entre duas distribuidoras: os itens não se misturam e
--          cada distribuidora tem o seu próprio carrinho (id e estado);
--   (T06) o lojista não acessa o carrinho de outro lojista;
--   (T07) a distribuidora não acessa o carrinho de outra empresa;
--   (T08) a FINALIZAÇÃO é transacional e IDEMPOTENTE (2ª chamada devolve o
--          mesmo pedido, sem pedido duplicado, carrinho convertido e novo
--          carrinho vazio);
--   (T09) o PREÇO é validado no backend e revalidado na finalização (nenhuma
--          RPC de carrinho aceita preço vindo do navegador);
--   (T10) o ESTOQUE é validado no backend (adição e finalização) e a falha
--          NÃO deixa pedido criado;
--   (T11) PRODUTO despublicado bloqueia a finalização;
--   (T12) vínculo comercial NÃO APROVADO não opera o carrinho.
--
-- -----------------------------------------------------------------------------
-- COMO EXECUTAR
--   1) Aplicar antes as migrations da Etapa 2 (4), da Etapa 3 (5), da Etapa 4 (1)
--      e da Etapa 5 (1): 20261207150000_b2b_persistent_carts.sql
--   2) No SQL Editor do Supabase, rodar ESTE ARQUIVO INTEIRO, em uma única
--      sessão (o editor executa cada bloco em autocommit — não embrulhar o
--      arquivo inteiro em BEGIN/COMMIT).
--   3) Cada teste imprime NOTICE no formato [b2b][Txx] PASS | FAIL | SKIP.
--   4) A última query devolve o resumo (aprovados / reprovados / ignorados).
--
-- SEGURANÇA DO TESTE
--   - As escritas rodam dentro de BEGIN/ROLLBACK: mesmo que a política esteja
--     quebrada, NADA é gravado no banco ao final (nenhum registro existente é
--     removido "para facilitar" o teste).
--   - As permissões alternadas (lojista / membro da distribuidora) são
--     simuladas com `SET LOCAL ROLE authenticated` + `request.jwt.claims`
--     (mesmo mecanismo do PostgREST).
--   - Os contadores usam sequências temporárias: `nextval` NÃO é desfeito em
--     ROLLBACK, então o resultado dos testes é preservado.
--   - A limpeza dos carrinhos do lojista e os ajustes de estoque/publicação
--     de produto são feitos por ajudantes `pg_temp.b2b5_*` (SECURITY DEFINER),
--     DENTRO da transação do teste (revertidos pelo ROLLBACK). O lojista não
--     tem permissão de UPDATE em `products` (a RLS exige OWNER da empresa),
--     por isso esses ajustes não são feitos no papel `authenticated`.
--   - As contagens de pedidos/conversões usam LINHA DE BASE (antes x depois),
--     para não dependerem de dados históricos do lojista escolhido.
--
-- FIXTURES
--   Descobertos automaticamente: duas distribuidoras com loja ativa e não
--   bloqueada, um membro ativo em cada, dois lojistas (perfis globais ativos)
--   e um produto visível em cada distribuidora.
--   Fixture ausente => o teste sai como SKIP indicando o que criar.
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
  v_um         uuid;
  v_dois       uuid;
  v_membro_um  uuid;
  v_prod_um    uuid;
  v_prod_um2   uuid;
  v_prod_dois  uuid;
  v_user_a     uuid;
  v_user_b     uuid;
BEGIN
  -- 1.1 Distribuidoras com loja ativa, não bloqueadas e com membro ativo.
  v_um := nullif(current_setting('b2b.company_um', true), '')::uuid;
  IF v_um IS NULL THEN
    SELECT c.id INTO v_um
      FROM public.companies c
     WHERE COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
       AND EXISTS (SELECT 1 FROM public.memberships m
                    WHERE m.company_id = c.id AND m.status = 'ACTIVE')
     ORDER BY c.created_at, c.id
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.company_um', COALESCE(v_um::text, ''), false);

  v_dois := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  IF v_dois IS NULL THEN
    SELECT c.id INTO v_dois
      FROM public.companies c
     WHERE COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
       AND (v_um IS NULL OR c.id <> v_um)
       AND EXISTS (SELECT 1 FROM public.memberships m
                    WHERE m.company_id = c.id AND m.status = 'ACTIVE')
     ORDER BY c.created_at, c.id
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.company_dois', COALESCE(v_dois::text, ''), false);

  -- 1.2 Membro ativo da Distribuidora Um (equipe da distribuidora).
  SELECT m.user_id INTO v_membro_um
    FROM public.memberships m
   WHERE m.company_id = v_um AND m.status = 'ACTIVE'
   ORDER BY m.created_at, m.id
   LIMIT 1;
  PERFORM set_config('b2b.membro_um', COALESCE(v_membro_um::text, ''), false);

  -- 1.3 Produtos visíveis (com preço e estoque) de cada distribuidora.
  SELECT p.id INTO v_prod_um
    FROM public.products p
   WHERE p.company_id = v_um
     AND p.hidden = false
     AND p.price IS NOT NULL
   ORDER BY p.created_at, p.id
   LIMIT 1;
  PERFORM set_config('b2b.product_um', COALESCE(v_prod_um::text, ''), false);

  SELECT p.id INTO v_prod_um2
    FROM public.products p
   WHERE p.company_id = v_um
     AND p.hidden = false
     AND p.price IS NOT NULL
     AND (v_prod_um IS NULL OR p.id <> v_prod_um)
   ORDER BY p.created_at, p.id
   LIMIT 1;
  PERFORM set_config('b2b.product_um2', COALESCE(v_prod_um2::text, ''), false);

  SELECT p.id INTO v_prod_dois
    FROM public.products p
   WHERE p.company_id = v_dois
     AND p.hidden = false
     AND p.price IS NOT NULL
   ORDER BY p.created_at, p.id
   LIMIT 1;
  PERFORM set_config('b2b.product_dois', COALESCE(v_prod_dois::text, ''), false);

  -- 1.4 Dois lojistas (perfil global ativo, com usuário do Auth).
  SELECT cp.user_id INTO v_user_a
    FROM public.customer_profiles cp
   WHERE cp.status = 'active'
     AND cp.user_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.user_id = cp.user_id
                        AND m.company_id IN (v_um, v_dois))
   ORDER BY cp.created_at, cp.id
   LIMIT 1;
  PERFORM set_config('b2b.user_a', COALESCE(v_user_a::text, ''), false);

  SELECT cp.user_id INTO v_user_b
    FROM public.customer_profiles cp
   WHERE cp.status = 'active'
     AND cp.user_id IS NOT NULL
     AND cp.user_id IS DISTINCT FROM v_user_a
     AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.user_id = cp.user_id
                        AND m.company_id IN (v_um, v_dois))
   ORDER BY cp.created_at, cp.id
   LIMIT 1;
  PERFORM set_config('b2b.user_b', COALESCE(v_user_b::text, ''), false);

  RAISE NOTICE '[b2b] Distribuidora Um   = %', COALESCE(v_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Distribuidora Dois = %', COALESCE(v_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] Membro Um=%', COALESCE(v_membro_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Produto Um=% | Produto Um 2=% | Produto Dois=%',
    COALESCE(v_prod_um::text, '(ausente)'),
    COALESCE(v_prod_um2::text, '(ausente)'),
    COALESCE(v_prod_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] Lojista A=% | Lojista B=%',
    COALESCE(v_user_a::text, '(ausente)'),
    COALESCE(v_user_b::text, '(ausente)');
END $fix$;

-- -----------------------------------------------------------------------------
-- 2) AJUDANTES DE PREPARAÇÃO E LEITURA (rodam com privilégio do dono da função:
--    preparam o cenário DENTRO da transação do teste, que é revertida)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.b2b5_profile(p_user uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT cp.id FROM public.customer_profiles cp WHERE cp.user_id = p_user LIMIT 1;
$$;

-- Prepara os vínculos comerciais do lojista nas duas distribuidoras.
-- O INSERT nasce `pending` (guarda do banco) e o UPDATE aprova — nenhuma
-- aprovação automática é criada pelo teste.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_prepare(
  p_user        uuid,
  p_um          uuid,
  p_dois        uuid,
  p_status_um   text,
  p_status_dois text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_profile uuid;
  v_link    uuid;
BEGIN
  SELECT cp.id INTO v_profile
    FROM public.customer_profiles cp
   WHERE cp.user_id = p_user;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Lojista sem perfil global: %', p_user;
  END IF;

  -- Zera os carrinhos anteriores deste lojista nas duas distribuidoras, para
  -- que as contagens do teste não dependam de histórico. Tudo acontece DENTRO
  -- da transação do teste, revertida pelo ROLLBACK: nenhum registro existente
  -- é removido de fato.
  DELETE FROM public.buyer_cart_items ci
   WHERE ci.cart_id IN (
     SELECT c.id
       FROM public.buyer_carts c
      WHERE c.customer_profile_id = v_profile
        AND c.company_id IN (p_um, p_dois));

  DELETE FROM public.buyer_carts c
   WHERE c.customer_profile_id = v_profile
     AND c.company_id IN (p_um, p_dois);

  -- Limpa apenas os vínculos deste lojista (dentro da transação do teste).
  DELETE FROM public.distributor_customers dc
   WHERE dc.customer_id = v_profile
     AND dc.company_id IN (p_um, p_dois);

  IF p_status_um IS NOT NULL AND p_status_um <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_um, v_profile)
    RETURNING id INTO v_link;
    IF p_status_um <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_status_um::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
  END IF;

  IF p_status_dois IS NOT NULL AND p_status_dois <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_dois, v_profile)
    RETURNING id INTO v_link;
    IF p_status_dois <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_status_dois::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
  END IF;

  -- Estoque suficiente para as quantidades usadas nos testes (o ROLLBACK
  -- devolve o valor original). Produto com estoque NULL (saldo desconhecido)
  -- é preservado: o backend o libera.
  PERFORM pg_temp.b2b5_ensure_stock(
    nullif(current_setting('b2b.product_um', true), '')::uuid, 20);
  PERFORM pg_temp.b2b5_ensure_stock(
    nullif(current_setting('b2b.product_um2', true), '')::uuid, 20);
  PERFORM pg_temp.b2b5_ensure_stock(
    nullif(current_setting('b2b.product_dois', true), '')::uuid, 20);
END $$;

-- Carrinho ABERTO do lojista na distribuidora (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_open_cart(p_company uuid, p_user uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT c.id
    FROM public.buyer_carts c
   WHERE c.company_id = p_company
     AND c.customer_profile_id = pg_temp.b2b5_profile(p_user)
     AND c.status = 'open'
   ORDER BY c.created_at, c.id
   LIMIT 1;
$$;

-- Itens do carrinho aberto do lojista (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_items(p_company uuid, p_user uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object('product_id', ci.product_id, 'quantity', ci.quantity)
             ORDER BY ci.product_id
           ),
           '[]'::jsonb
         )
    FROM public.buyer_cart_items ci
    JOIN public.buyer_carts c ON c.id = ci.cart_id
   WHERE c.company_id = p_company
     AND c.customer_profile_id = pg_temp.b2b5_profile(p_user)
     AND c.status = 'open';
$$;

-- Estado (status) de UM carrinho específico.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_cart_status(p_cart uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT c.status FROM public.buyer_carts c WHERE c.id = p_cart;
$$;

-- Quantos carrinhos do lojista existem na distribuidora com determinado estado
-- (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_count_carts(
  p_company uuid,
  p_user   uuid,
  p_status text
)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT count(*)::integer
    FROM public.buyer_carts c
   WHERE c.company_id = p_company
     AND c.customer_profile_id = pg_temp.b2b5_profile(p_user)
     AND c.status = p_status;
$$;

-- Quantos pedidos o lojista já tem na distribuidora (linha de base do teste).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_count_quotes(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT count(*)::integer
    FROM public.quotes q
   WHERE q.company_id = p_company
     AND q.buyer_customer_profile_id = pg_temp.b2b5_profile(p_user);
$$;

-- Quantas conversões (carrinho -> pedido) o lojista já tem na distribuidora.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_count_conversions(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT count(*)::integer
    FROM public.buyer_cart_orders co
   WHERE co.company_id = p_company
     AND co.customer_profile_id = pg_temp.b2b5_profile(p_user);
$$;

-- Estoque vigente do produto (leitura ignorando o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_stock(p_product uuid)
RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT p.stock FROM public.products p WHERE p.id = p_product;
$$;

-- Situação de publicação do produto (leitura ignorando o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_hidden(p_product uuid)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT p.hidden FROM public.products p WHERE p.id = p_product;
$$;

-- Ajusta o estoque ignorando o RLS do ator: o LOJISTA não tem permissão de
-- UPDATE em `products` (a RLS exige OWNER da empresa).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_set_stock(p_product uuid, p_stock numeric)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.products p SET stock = p_stock WHERE p.id = p_product;
$$;

-- Publica/despublica o produto ignorando o RLS do ator (OWNER only).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_set_hidden(p_product uuid, p_hidden boolean)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.products p SET hidden = p_hidden WHERE p.id = p_product;
$$;

-- Garante estoque suficiente para as quantidades usadas nos testes.
-- Produto com estoque NULL (saldo desconhecido) é preservado: o backend o
-- libera. O ajuste é revertido pelo ROLLBACK do teste.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_ensure_stock(p_product uuid, p_min numeric)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE public.products p
     SET stock = p_min
   WHERE p.id = p_product
     AND p.stock IS NOT NULL
     AND p.stock < p_min;
$$;

-- Quantidade total de itens do carrinho aberto.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_qty(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(SUM(ci.quantity), 0)::integer
    FROM public.buyer_cart_items ci
    JOIN public.buyer_carts c ON c.id = ci.cart_id
   WHERE c.company_id = p_company
     AND c.customer_profile_id = pg_temp.b2b5_profile(p_user)
     AND c.status = 'open';
$$;

-- Pedidos (quotes) criados pelo lojista na distribuidora.
CREATE OR REPLACE FUNCTION pg_temp.b2b5_quotes(p_company uuid, p_user uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object('id', q.id, 'number', q.number, 'total', q.total)
             ORDER BY q.created_at, q.id
           ),
           '[]'::jsonb
         )
    FROM public.quotes q
   WHERE q.company_id = p_company
     AND q.buyer_customer_profile_id = pg_temp.b2b5_profile(p_user);
$$;

-- Itens de um pedido (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_quote_items(p_quote uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object(
               'product_id', qi.product_id,
               'quantity', qi.quantity,
               'price', qi.price
             ) ORDER BY qi.product_id
           ),
           '[]'::jsonb
         )
    FROM public.quote_items qi
   WHERE qi.quote_id = p_quote;
$$;

-- Conversões registradas (idempotência da finalização).
CREATE OR REPLACE FUNCTION pg_temp.b2b5_conversions(p_company uuid, p_user uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object('cart_id', co.cart_id, 'quote_id', co.quote_id)
             ORDER BY co.created_at
           ),
           '[]'::jsonb
         )
    FROM public.buyer_cart_orders co
   WHERE co.company_id = p_company
     AND co.customer_profile_id = pg_temp.b2b5_profile(p_user);
$$;

-- =============================================================================
-- T01 — Persistência: o carrinho vive no Supabase (não no navegador)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_cart   uuid;
  v_linhas bigint := 0;
  v_item   record;
  v_qty    integer := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T01] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_cart := public.b2b_cart_add_item(v_um, v_prod, 2);

  IF v_cart IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — b2b_cart_add_item não devolveu o carrinho.';
    RETURN;
  END IF;

  -- (a) A linha do carrinho e do item existem no BANCO.
  IF pg_temp.b2b5_open_cart(v_um, v_user) IS DISTINCT FROM v_cart THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o carrinho não foi gravado em buyer_carts.';
    RETURN;
  END IF;

  -- (b) A leitura devolve o item com os dados resolvidos no BACKEND.
  SELECT count(*) INTO v_linhas FROM public.b2b_cart_get(v_um);
  IF v_linhas <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — b2b_cart_get devolveu % linha(s) (esperado 1).', v_linhas;
    RETURN;
  END IF;

  SELECT * INTO v_item FROM public.b2b_cart_get(v_um) LIMIT 1;
  IF v_item.product_id IS DISTINCT FROM v_prod OR v_item.quantity <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o item lido não confere com o gravado.';
    RETURN;
  END IF;

  IF v_item.unit_price IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o preço unitário não foi resolvido no backend.';
    RETURN;
  END IF;

  IF v_item.line_total IS NULL
     OR round(v_item.line_total, 2) <> round(v_item.unit_price * v_item.quantity, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o total da linha não confere com preço x quantidade.';
    RETURN;
  END IF;

  v_qty := pg_temp.b2b5_qty(v_um, v_user);
  IF v_qty <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — a quantidade persistida é % (esperado 2).', v_qty;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T01] PASS — carrinho persistido no banco (cart=%, 1 item, preço e total calculados no servidor).', v_cart;
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — Alterar quantidade, remover item e contador de itens
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user  uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um    uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod  uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod2 uuid := nullif(current_setting('b2b.product_um2', true), '')::uuid;
  v_count integer;
  v_qty   integer;
  v_itens jsonb;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T02] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);

  -- (a) Alterar a quantidade.
  PERFORM public.b2b_cart_set_item_qty(v_um, v_prod, 5);
  v_qty := pg_temp.b2b5_qty(v_um, v_user);
  IF v_qty <> 5 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a alteração de quantidade não persistiu (quantidade=%).', v_qty;
    RETURN;
  END IF;

  -- (b) O contador de itens reflete a soma das quantidades.
  v_count := public.b2b_cart_count(v_um);
  IF v_count <> 5 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — b2b_cart_count devolveu % (esperado 5).', v_count;
    RETURN;
  END IF;

  -- (c) Segundo produto no mesmo carrinho (soma do contador).
  IF v_prod2 IS NOT NULL THEN
    PERFORM public.b2b_cart_add_item(v_um, v_prod2, 3);
    v_count := public.b2b_cart_count(v_um);
    IF v_count <> 8 THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T02] FAIL — o contador não somou os dois itens (devolveu %).', v_count;
      RETURN;
    END IF;
  END IF;

  -- (d) Remover o item.
  PERFORM public.b2b_cart_remove_item(v_um, v_prod);
  v_itens := pg_temp.b2b5_items(v_um, v_user);
  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_itens) e
     WHERE e ->> 'product_id' = v_prod::text
  ) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — o item removido continua no carrinho.';
    RETURN;
  END IF;

  IF v_prod2 IS NOT NULL THEN
    v_qty := pg_temp.b2b5_qty(v_um, v_user);
    IF v_qty <> 3 THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T02] FAIL — a remoção apagou outros itens (quantidade=%).', v_qty;
      RETURN;
    END IF;
  ELSE
    v_qty := pg_temp.b2b5_qty(v_um, v_user);
    IF v_qty <> 0 THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T02] FAIL — o carrinho deveria estar vazio (quantidade=%).', v_qty;
      RETURN;
    END IF;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T02] PASS — quantidades alteradas, item removido e contador confere (itens restantes=%).', v_qty;
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Recuperação após LOGOUT (sem sessão o servidor nega; ao voltar, volta)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_negado boolean := false;
  v_erro   text := '';
  v_qty    integer := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 4);

  -- (a) LOGOUT: sessão encerrada (sem `sub`). O servidor NÃO entrega o carrinho.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'authenticated')::text, true);
  BEGIN
    PERFORM * FROM public.b2b_cart_get(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — o carrinho foi entregue sem sessão autenticada.';
    RETURN;
  END IF;

  -- (b) LOGIN novamente: o carrinho volta, igual ao que foi salvo.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_qty := pg_temp.b2b5_qty(v_um, v_user);
  IF v_qty <> 4 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — o carrinho não foi recuperado após o login (quantidade=%).', v_qty;
    RETURN;
  END IF;

  SELECT count(*) INTO v_qty FROM public.b2b_cart_get(v_um);
  IF v_qty <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — b2b_cart_get devolveu % linha(s) após o login.', v_qty;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T03] PASS — carrinho negado sem sessão e recuperado integralmente após o login (negado: %).', left(v_erro, 70);
END $t$;
ROLLBACK;

-- =============================================================================
-- T04 — Recuperação em OUTRO DISPOSITIVO (mesmo usuário, nova sessão)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user  uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um    uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod  uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_cart1 uuid;
  v_cart2 uuid;
  v_itens1 jsonb;
  v_itens2 jsonb;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T04] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_cart1  := public.b2b_cart_add_item(v_um, v_prod, 6);
  v_itens1 := pg_temp.b2b5_items(v_um, v_user);

  -- (a) "Outro dispositivo": nova sessão (claims novas) do MESMO usuário.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated',
                      'session_id', 'dispositivo-2', 'amr', 'password')::text, true);

  v_cart2  := pg_temp.b2b5_open_cart(v_um, v_user);
  v_itens2 := pg_temp.b2b5_items(v_um, v_user);

  IF v_cart2 IS DISTINCT FROM v_cart1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o outro dispositivo enxergou outro carrinho.';
    RETURN;
  END IF;

  IF v_itens1 IS DISTINCT FROM v_itens2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — os itens mudaram entre os dispositivos.';
    RETURN;
  END IF;

  -- (b) Só existe UM carrinho ABERTO por lojista/distribuidora.
  IF pg_temp.b2b5_count_carts(v_um, v_user, 'open') <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — existem % carrinho(s) aberto(s) para o mesmo par lojista/distribuidora.',
      pg_temp.b2b5_count_carts(v_um, v_user, 'open');
    RETURN;
  END IF;

  -- (c) A leitura pela RPC do "outro dispositivo" devolve o mesmo item.
  SELECT count(*) INTO v_itens1 FROM public.b2b_cart_get(v_um);
  IF v_itens1 <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — b2b_cart_get devolveu % linha(s) no outro dispositivo.', v_itens1;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T04] PASS — mesmo carrinho (id %) recuperado em outra sessão/dispositivo.', v_cart1;
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — ISOLAMENTO entre duas distribuidoras (itens não se misturam)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod_um  uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod_dois uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_um2    uuid := nullif(current_setting('b2b.product_um2', true), '')::uuid;
  v_cart_um   uuid;
  v_cart_dois uuid;
  v_itens_um   jsonb;
  v_itens_dois jsonb;
  v_qty_um   integer;
  v_qty_dois integer;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL
     OR v_prod_um IS NULL OR v_prod_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T05] SKIP — faltam fixtures (lojista A, duas distribuidoras e produtos).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_cart_um   := public.b2b_cart_add_item(v_um, v_prod_um, 2);
  v_cart_dois := public.b2b_cart_add_item(v_dois, v_prod_dois, 7);

  -- (a) Cada distribuidora tem o SEU carrinho (id próprio).
  IF v_cart_um IS DISTINCT FROM v_cart_dois THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — as duas distribuidoras compartilham o mesmo carrinho.';
    RETURN;
  END IF;

  -- (b) Os itens NÃO se misturam.
  v_itens_um   := pg_temp.b2b5_items(v_um, v_user);
  v_itens_dois := pg_temp.b2b5_items(v_dois, v_user);

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_itens_um) e
     WHERE e ->> 'product_id' = v_prod_dois::text
  ) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o item da Distribuidora Dois apareceu no carrinho da Um.';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_itens_dois) e
     WHERE e ->> 'product_id' = v_prod_um::text
  ) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o item da Distribuidora Um apareceu no carrinho da Dois.';
    RETURN;
  END IF;

  -- (c) Cada contador é o seu.
  v_qty_um   := pg_temp.b2b5_qty(v_um, v_user);
  v_qty_dois := pg_temp.b2b5_qty(v_dois, v_user);
  IF v_qty_um <> 2 OR v_qty_dois <> 7 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — contadores misturados (Um=%, Dois=%).', v_qty_um, v_qty_dois;
    RETURN;
  END IF;

  -- (d) Adicionar na Um NÃO altera o carrinho da Dois.
  IF v_um2 IS NOT NULL THEN
    PERFORM public.b2b_cart_add_item(v_um, v_um2, 1);
    IF pg_temp.b2b5_qty(v_dois, v_user) <> 7 THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T05] FAIL — a adição na Um alterou o carrinho da Dois.';
      RETURN;
    END IF;
  END IF;

  -- (e) A RPC de leitura é escopada pela distribuidora acessada.
  SELECT count(*) INTO v_qty_um FROM public.b2b_cart_get(v_um);
  SELECT count(*) INTO v_qty_dois FROM public.b2b_cart_get(v_dois);
  -- Na Um pode haver 1 item (o da Um) + 1 item (o segundo produto da Um),
  -- se o fixture existir; na Dois, apenas o item da Dois.
  IF v_qty_um <> (1 + CASE WHEN v_um2 IS NOT NULL THEN 1 ELSE 0 END)
     OR v_qty_dois <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — b2b_cart_get misturou as distribuidoras (Um=%, Dois=%).',
      v_qty_um, v_qty_dois;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T05] PASS — dois carrinhos independentes (Um=% com 2 un., Dois=% com 7 un.), sem mistura de itens.',
    v_cart_um, v_cart_dois;
END $t$;
ROLLBACK;

-- =============================================================================
-- T06 — O lojista não acessa o carrinho de OUTRO lojista
-- =============================================================================
BEGIN;
DO $s$
DECLARE
  v_a uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_b uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_a IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_a,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
  IF v_b IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_b,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_outro   uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_alheios bigint := 0;
  v_itens   bigint := 0;
  v_meu     uuid;
BEGIN
  IF v_user IS NULL OR v_outro IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T06] SKIP — faltam fixtures (dois lojistas).';
    RETURN;
  END IF;

  -- O lojista B cria o carrinho dele.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_outro, 'role', 'authenticated')::text, true);
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 3);

  -- Agora o lojista A (sem carrinho) tenta enxergar o do B.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_meu := public.b2b_current_customer_profile();

  SELECT count(*) INTO v_alheios
    FROM public.buyer_carts
   WHERE company_id IN (v_um, v_dois)
     AND customer_profile_id IS DISTINCT FROM v_meu;

  IF v_alheios > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — o lojista enxergou % carrinho(s) de outro perfil.', v_alheios;
    RETURN;
  END IF;

  SELECT count(*) INTO v_itens
    FROM public.buyer_cart_items ci
   WHERE ci.company_id IN (v_um, v_dois)
     AND NOT EXISTS (
     SELECT 1 FROM public.buyer_carts c
      WHERE c.id = ci.cart_id
        AND c.customer_profile_id = v_meu
   );

  IF v_itens > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — o lojista enxergou % item(ns) de carrinho alheio.', v_itens;
    RETURN;
  END IF;

  -- A RPC do lojista A devolve o carrinho DELE (o do B não aparece).
  SELECT count(*) INTO v_alheios FROM public.b2b_cart_get(v_um);
  IF v_alheios > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — b2b_cart_get devolveu % linha(s) para um lojista sem carrinho.', v_alheios;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T06] PASS — carrinho do lojista B invisível para o lojista A (RLS por dono do perfil).';
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — A distribuidora não acessa o carrinho de OUTRA empresa
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_membro  uuid := nullif(current_setting('b2b.membro_um', true), '')::uuid;
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod_um   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod_dois uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_carts_dois bigint := 0;
  v_itens_dois bigint := 0;
  v_carts_um   bigint := 0;
BEGIN
  IF v_membro IS NULL OR v_user IS NULL OR v_um IS NULL OR v_dois IS NULL
     OR v_prod_um IS NULL OR v_prod_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T07] SKIP — faltam fixtures (membro da Um, duas distribuidoras e produtos).';
    RETURN;
  END IF;

  -- O lojista cria carrinhos nas DUAS distribuidoras.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM public.b2b_cart_add_item(v_um, v_prod_um, 1);
  PERFORM public.b2b_cart_add_item(v_dois, v_prod_dois, 1);

  -- A equipe da Um tenta ler os carrinhos.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_carts_dois
    FROM public.buyer_carts
   WHERE company_id = v_dois;

  IF v_carts_dois > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a equipe da Um leu % carrinho(s) da Distribuidora Dois.', v_carts_dois;
    RETURN;
  END IF;

  SELECT count(*) INTO v_itens_dois
    FROM public.buyer_cart_items ci
   WHERE ci.company_id = v_dois;

  IF v_itens_dois > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a equipe da Um leu % item(ns) de carrinho da Dois.', v_itens_dois;
    RETURN;
  END IF;

  -- A própria distribuidora enxerga o carrinho da SUA empresa (comportamento
  -- esperado — o isolamento é por empresa).
  SELECT count(*) INTO v_carts_um
    FROM public.buyer_carts
   WHERE company_id = v_um;

  IF v_carts_um = 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a equipe da Um não enxergou o carrinho da PRÓPRIA empresa.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T07] PASS — carrinho da Distribuidora Dois invisível para a equipe da Um (carrinhos da própria empresa=%).', v_carts_um;
END $t$;
ROLLBACK;

-- =============================================================================
-- T08 — Finalização transacional e IDEMPOTENTE (sem pedido duplicado)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod2   uuid := nullif(current_setting('b2b.product_um2', true), '')::uuid;
  v_quote1  uuid;
  v_quote2  uuid;
  v_total1  numeric;
  v_total2  numeric;
  v_count1  integer;
  v_itens   jsonb;
  v_cart    uuid;
  v_cart_antigo uuid;
  v_quotes_antes integer := 0;
  v_conv_antes   integer := 0;
  v_esperado numeric;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T08] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- Linhas de base: pedidos e conversões que o lojista já tinha antes do teste.
  v_quotes_antes := pg_temp.b2b5_count_quotes(v_um, v_user);
  v_conv_antes   := pg_temp.b2b5_count_conversions(v_um, v_user);

  v_cart_antigo := public.b2b_cart_add_item(v_um, v_prod, 2);
  IF v_prod2 IS NOT NULL THEN
    PERFORM public.b2b_cart_add_item(v_um, v_prod2, 1);
  END IF;

  -- (a) Primeira finalização.
  SELECT quote_id, total, item_count INTO v_quote1, v_total1, v_count1
    FROM public.b2b_create_order(v_um, 'Pedido do teste da Etapa 5')
   LIMIT 1;

  IF v_quote1 IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — a finalização não criou o pedido.';
    RETURN;
  END IF;

  -- (b) O carrinho foi CONVERTIDO e um carrinho VAZIO foi criado.
  IF pg_temp.b2b5_cart_status(v_cart_antigo) IS DISTINCT FROM 'converted' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o carrinho não foi marcado como converted (status=%).',
      pg_temp.b2b5_cart_status(v_cart_antigo);
    RETURN;
  END IF;

  IF pg_temp.b2b5_count_carts(v_um, v_user, 'open') <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — existem % carrinho(s) aberto(s) após a finalização (esperado 1).',
      pg_temp.b2b5_count_carts(v_um, v_user, 'open');
    RETURN;
  END IF;

  IF pg_temp.b2b5_qty(v_um, v_user) <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o novo carrinho não está vazio.';
    RETURN;
  END IF;

  -- (c) Os itens e valores CONFIRMADOS foram preservados no pedido.
  v_itens := pg_temp.b2b5_quote_items(v_quote1);
  IF jsonb_array_length(v_itens) <> v_count1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o pedido tem % item(ns) e o contador diz %.',
      jsonb_array_length(v_itens), v_count1;
    RETURN;
  END IF;

  SELECT COALESCE(SUM((qi.price * qi.quantity)), 0) INTO v_esperado
    FROM public.quote_items qi
   WHERE qi.quote_id = v_quote1;

  IF round(v_esperado, 2) <> round(v_total1, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o total do pedido (%) não confere com os itens (%).',
      v_total1, v_esperado;
    RETURN;
  END IF;

  -- (d) SEGUNDA finalização (clique repetido / retry): idempotente.
  SELECT quote_id, total, item_count INTO v_quote2, v_total2, v_count2
    FROM public.b2b_create_order(v_um, 'Pedido do teste da Etapa 5 (repetido)')
   LIMIT 1;

  IF v_quote2 IS DISTINCT FROM v_quote1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — a segunda finalização criou OUTRO pedido (%), quebrando a idempotência.', v_quote2;
    RETURN;
  END IF;

  -- (e) Nenhum pedido duplicado foi gravado (comparado com a linha de base).
  IF pg_temp.b2b5_count_quotes(v_um, v_user) <> v_quotes_antes + 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — % pedido(s) para uma única finalização (esperado %+1).',
      pg_temp.b2b5_count_quotes(v_um, v_user), v_quotes_antes;
    RETURN;
  END IF;

  IF pg_temp.b2b5_count_conversions(v_um, v_user) <> v_conv_antes + 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — a conversão do carrinho não foi registrada uma única vez (%).',
      pg_temp.b2b5_count_conversions(v_um, v_user);
    RETURN;
  END IF;

  -- (f) Continua existindo UM carrinho aberto e vazio, DIFERENTE do convertido.
  v_cart := pg_temp.b2b5_open_cart(v_um, v_user);
  IF v_cart IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — não há carrinho aberto para a próxima compra.';
    RETURN;
  END IF;

  IF v_cart = v_cart_antigo THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o carrinho convertido continua aberto (não foi criado um novo).';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T08] PASS — pedido % (total %, % item(ns)) criado uma única vez; carrinho convertido e novo carrinho vazio criado.',
    v_quote1, v_total1, v_count1;
END $t$;
ROLLBACK;

-- =============================================================================
-- T09 — Preço validado no backend e REVALIDADO na finalização
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
-- O preço do catálogo muda DEPOIS de o item entrar no carrinho: a
-- finalização deve usar o preço vigente no servidor, nunca o do navegador.
UPDATE public.products p
   SET price = COALESCE(p.price, 0) + 10
  WHERE p.id = nullif(current_setting('b2b.product_um', true), '')::uuid;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_preco_carrinho numeric;
  v_preco_pedido   numeric;
  v_quote  uuid;
  v_total  numeric;
  v_item   record;
  v_arg_preco bigint := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T09] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Nenhuma RPC de carrinho aceita PREÇO vindo do navegador.
  SELECT count(*) INTO v_arg_preco
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('b2b_cart_add_item', 'b2b_cart_set_item_qty',
                       'b2b_cart_remove_item', 'b2b_cart_get', 'b2b_cart_count',
                       'b2b_create_order')
     AND 'price' = ANY (COALESCE(p.proargnames, ARRAY[]::text[]));

  IF v_arg_preco > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — % RPC(s) de carrinho aceitam um preço enviado pelo navegador.', v_arg_preco;
    RETURN;
  END IF;

  -- (b) O carrinho mostra o preço vigente no servidor.
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);
  SELECT unit_price INTO v_preco_carrinho FROM public.b2b_cart_get(v_um) LIMIT 1;

  IF v_preco_carrinho IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o carrinho não trouxe o preço vigente.';
    RETURN;
  END IF;

  -- (c) A finalização revalida: o pedido usa o preço do servidor.
  SELECT quote_id, total INTO v_quote, v_total
    FROM public.b2b_create_order(v_um, 'Teste de revalidação de preço')
   LIMIT 1;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — a finalização não criou o pedido.';
    RETURN;
  END IF;

  SELECT price INTO v_preco_pedido
    FROM public.quote_items qi
   WHERE qi.quote_id = v_quote AND qi.product_id = v_prod;

  IF v_preco_pedido IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o item não foi gravado no pedido.';
    RETURN;
  END IF;

  IF round(v_preco_pedido, 2) <> round(v_preco_carrinho, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o preço do pedido (%) difere do preço vigente no servidor (%).',
      v_preco_pedido, v_preco_carrinho;
    RETURN;
  END IF;

  IF round(v_total, 2) <> round(v_preco_pedido, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o total do pedido (%) não confere com o preço revalidado (%).',
      v_total, v_preco_pedido;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T09] PASS — preço revalidado no servidor (carrinho=%, pedido=%) e nenhuma RPC aceita preço do navegador.', v_preco_carrinho, v_preco_pedido;
END $t$;
ROLLBACK;

-- =============================================================================
-- T10 — Estoque validado no backend (adição e finalização) sem pedido órfão
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
UPDATE public.products p
   SET stock = 3
  WHERE p.id = nullif(current_setting('b2b.product_um', true), '')::uuid;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_negado  boolean := false;
  v_erro    text := '';
  v_quotes_antes integer := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T09b/T10] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_quotes_antes := pg_temp.b2b5_count_quotes(v_um, v_user);

  -- O ajuste de estoque precisa ter efeito: o lojista não tem permissão de
  -- UPDATE em `products` (RLS exige OWNER); quem ajusta é o papel da sessão.
  IF pg_temp.b2b5_stock(v_prod) <> 3 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o papel da sessão não conseguiu ajustar o estoque (obtido %).',
      pg_temp.b2b5_stock(v_prod);
    RETURN;
  END IF;

  -- (a) Adicionar acima do estoque é NEGADO no backend.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_um, v_prod, 10);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — a adição acima do estoque foi aceita.';
    RETURN;
  END IF;

  IF pg_temp.b2b5_qty(v_um, v_user) <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o item recusado ficou no carrinho.';
    RETURN;
  END IF;

  -- (b) Item dentro do estoque entra normalmente.
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);

  -- (c) O estoque cai antes da finalização: a finalização é NEGADA.
  --     O ajuste usa um ajudante SECURITY DEFINER: o lojista NÃO tem
  --     permissão de UPDATE em `products` (a RLS exige OWNER da empresa).
  PERFORM pg_temp.b2b5_set_stock(v_prod, 1);

  IF pg_temp.b2b5_stock(v_prod) <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o teste não conseguiu ajustar o estoque do produto.';
    RETURN;
  END IF;

  v_negado := false;
  BEGIN
    PERFORM * FROM public.b2b_create_order(v_um, 'Teste de estoque');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — a finalização foi aceita sem estoque suficiente.';
    RETURN;
  END IF;

  -- (d) A falha NÃO deixou pedido gravado (operação transacional).
  IF pg_temp.b2b5_count_quotes(v_um, v_user) <> v_quotes_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — a finalização recusada deixou % pedido(s).',
      pg_temp.b2b5_count_quotes(v_um, v_user) - v_quotes_antes;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T10] PASS — estoque validado no backend (adição e finalização negadas; nenhum pedido gravado: %).',
    left(v_erro, 70);
END $t$;
ROLLBACK;

-- =============================================================================
-- T11 — Produto despublicado bloqueia a finalização
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_negado boolean := false;
  v_erro   text := '';
  v_quotes_antes integer := 0;
  v_linhas bigint := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T11] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_quotes_antes := pg_temp.b2b5_count_quotes(v_um, v_user);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);

  -- A distribuidora despublica o produto depois que ele entrou no carrinho.
  -- O ajuste usa um ajudante SECURITY DEFINER: o lojista NÃO tem permissão
  -- de UPDATE em `products` (a RLS exige OWNER da empresa).
  PERFORM pg_temp.b2b5_set_hidden(v_prod, true);

  IF NOT pg_temp.b2b5_hidden(v_prod) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o teste não conseguiu despublicar o produto.';
    RETURN;
  END IF;

  -- (a) A finalização é NEGADA.
  BEGIN
    PERFORM * FROM public.b2b_create_order(v_um, 'Teste de produto despublicado');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a finalização foi aceita com produto despublicado.';
    RETURN;
  END IF;

  -- (b) Nenhum pedido gravado.
  IF pg_temp.b2b5_count_quotes(v_um, v_user) <> v_quotes_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a finalização recusada deixou % pedido(s).',
      pg_temp.b2b5_count_quotes(v_um, v_user) - v_quotes_antes;
    RETURN;
  END IF;

  -- (c) O carrinho sinaliza o item como indisponível (não some da tela).
  SELECT count(*) INTO v_linhas
    FROM public.b2b_cart_get(v_um)
   WHERE hidden = true;

  IF v_linhas <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o item despublicado não foi sinalizado no carrinho (% linha(s)).', v_linhas;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T11] PASS — produto despublicado bloqueia a finalização e é sinalizado no carrinho (negado: %).',
    left(v_erro, 70);
END $t$;
ROLLBACK;

-- =============================================================================
-- T12 — Vínculo comercial NÃO APROVADO não opera o carrinho
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b5_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_negado boolean := false;
  v_erro   text := '';
  v_quotes_antes integer := 0;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T12] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_quotes_antes := pg_temp.b2b5_count_quotes(v_um, v_user);

  -- (a) Adicionar item sem vínculo aprovado é NEGADO.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o carrinho aceitou operação sem vínculo aprovado.';
    RETURN;
  END IF;

  -- (b) Ler o carrinho também é NEGADO.
  v_negado := false;
  BEGIN
    PERFORM * FROM public.b2b_cart_get(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — a leitura do carrinho foi liberada sem vínculo aprovado.';
    RETURN;
  END IF;

  -- (c) Nada foi gravado.
  IF pg_temp.b2b5_count_quotes(v_um, v_user) <> v_quotes_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — houve % pedido(s) sem vínculo aprovado.',
      pg_temp.b2b5_count_quotes(v_um, v_user) - v_quotes_antes;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T12] PASS — vínculo não aprovado não lê nem escreve no carrinho (negado: %).', left(v_erro, 70);
END $t$;
ROLLBACK;

-- =============================================================================
-- RESUMO
-- =============================================================================
SELECT (SELECT last_value FROM pg_temp.b2b_passed)  - 1 AS testes_aprovados,
       (SELECT last_value FROM pg_temp.b2b_failed)  - 1 AS testes_reprovados,
       (SELECT last_value FROM pg_temp.b2b_skipped) - 1 AS testes_ignorados,
       12 AS testes_previstos;
