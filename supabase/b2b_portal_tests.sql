-- =============================================================================
-- ETAPA 7 — TESTES DO PORTAL B2B MULTIDISTRIBUIDORA
-- =============================================================================
-- Arquivo : supabase/b2b_portal_tests.sql
-- Objetivo: provar, no proprio banco, que a interface do portal do lojista:
--   (T01) ISOLA o lojista: `b2b_my_relationships`, `b2b_my_carts` e
--          `b2b_my_summary` devolvem SOMENTE os dados do lojista autenticado;
--   (T02) mantem CARRINHOS SEPARADOS por distribuidora, com o total
--          calculado no servidor (identico ao carrinho oficial);
--   (T03) NAO VAZA preco nem total comercial quando o vinculo nao esta
--          aprovado (bloqueado) e nao expoe a funcao de preco protegido ao
--          lojista;
--   (T04) permite ver e ATUALIZAR o cadastro global apenas nos campos
--          permitidos (status, e-mail e user_id ficam intactos) e bloqueia a
--          alteracao direta da tabela pelo lojista;
--   (T05) mantem o RESUMO do portal coerente com as listas;
--   (T06) aplica a REGRA DE SOLICITACAO (rejeitado pode solicitar de novo;
--          bloqueado nao pode; a solicitacao reabre como pendente);
--   (T07) reflete o PEDIDO finalizado no resumo e na contagem da
--          distribuidora;
--   (T08) devolve os DADOS DE EXIBICAO das distribuidoras (nome, slug,
--          status, loja habilitada) sem duplicar vinculos.
--
-- -----------------------------------------------------------------------------
-- COMO EXECUTAR
--   1) Aplicar antes TODAS as migrations anteriores e a migration da Etapa 7:
--      20261207170000_b2b_portal.sql
--   2) No SQL Editor do Supabase, rodar ESTE ARQUIVO INTEIRO, em uma unica
--      sessao (o editor executa cada bloco em autocommit — nao embrulhar o
--      arquivo inteiro em BEGIN/COMMIT).
--   3) Cada teste imprime NOTICE no formato [b2b][Txx] PASS | FAIL | SKIP.
--   4) A ultima query devolve o resumo (aprovados / reprovados / ignorados).
--
-- SEGURANCA DO TESTE
--   - As escritas rodam dentro de BEGIN/ROLLBACK: mesmo que uma politica
--     esteja quebrada, NADA e gravado no banco ao final (nenhum registro
--     existente e removido "para facilitar" o teste).
--   - As permissoes do lojista sao simuladas com `SET LOCAL ROLE
--     authenticated` + `request.jwt.claims` (mesmo mecanismo do PostgREST).
--     A troca de papel acontece DENTRO de cada bloco de teste
--     (`EXECUTE 'SET LOCAL ROLE authenticated'` / `EXECUTE 'RESET ROLE'`):
--     assim os ajudantes `pg_temp.b2b7_*` so sao chamados com o papel do dono
--     da sessao. Isso e necessario porque, no PostgreSQL 15+, o esquema
--     temporario concede USAGE somente a sessao que o criou — com o papel
--     `authenticated` o lojista nao enxergaria nem os contadores nem os
--     ajudantes do esquema `pg_temp`.
--   - A limpeza dos carrinhos, a reconciliacao do cadastro comercial, a
--     mudanca de status do vinculo e os ajustes de estoque sao feitos por
--     ajudantes `pg_temp.b2b7_*` (SECURITY DEFINER), DENTRO da transacao do
--     teste (revertidos pelo ROLLBACK).
--   - Nenhuma aprovacao automatica: o teste muda o status do vinculo de
--     forma EXPLICITA e dentro da transacao revertida.
--
-- FIXTURES
--   Descobertos automaticamente: duas distribuidoras com loja ativa e nao
--   bloqueada (com produtos com preco), dois lojistas (perfis globais
--   ativos) e um produto visivel em cada distribuidora.
--   Fixture ausente => o teste sai como SKIP indicando o que criar.
--   Para fixar manualmente (antes de rodar o script):
--     SELECT set_config('b2b.company_um',   '<uuid Distribuidora Um>', false);
--     SELECT set_config('b2b.company_dois', '<uuid Distribuidora Dois>', false);
--
-- NOTA SOBRE CONTAGENS
--   As contagens de vinculos/carrinhos sao sempre restringidas as DUAS
--   distribuidoras do cenario: um lojista real pode ter vinculos com outras
--   distribuidoras, e isso nao pode ser tratado como falha.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0) Contadores (GUCs proprios da sessao)
-- -----------------------------------------------------------------------------
-- Os contadores usam parametros customizados (GUCs) em vez de sequencias no
-- esquema temporario: no PostgreSQL 15+ o schema `pg_temp` concede USAGE
-- somente ao dono da sessao, e o papel `authenticated` nao enxergaria nem as
-- sequencias nem os ajudantes `pg_temp.b2b7_*`. Os GUCs nao dependem de ACL.
SELECT set_config('b2b7.passed',  '0', false),
       set_config('b2b7.failed',  '0', false),
       set_config('b2b7.skipped', '0', false);

-- -----------------------------------------------------------------------------
-- 1) DESCOBERTA DOS FIXTURES
-- -----------------------------------------------------------------------------
DO $fix$
DECLARE
  v_um        uuid;
  v_dois      uuid;
  v_prod_um   uuid;
  v_prod_dois uuid;
  v_user_a    uuid;
  v_user_b    uuid;
BEGIN
  -- 1.1 Distribuidoras com loja ativa, nao bloqueada e com produto com preco.
  v_um := nullif(current_setting('b2b.company_um', true), '')::uuid;
  IF v_um IS NULL THEN
    SELECT c.id INTO v_um
      FROM public.companies c
     WHERE COALESCE(c.store_enabled, false) = true
       AND COALESCE(c.access_blocked, false) = false
       AND EXISTS (SELECT 1 FROM public.products p
                    WHERE p.company_id = c.id AND p.hidden = false AND p.price IS NOT NULL)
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
       AND EXISTS (SELECT 1 FROM public.products p
                    WHERE p.company_id = c.id AND p.hidden = false AND p.price IS NOT NULL)
     ORDER BY c.created_at, c.id
     LIMIT 1;
  END IF;
  PERFORM set_config('b2b.company_dois', COALESCE(v_dois::text, ''), false);

  -- 1.2 Produtos visiveis (com preco) de cada distribuidora.
  SELECT p.id INTO v_prod_um
    FROM public.products p
   WHERE p.company_id = v_um
     AND p.hidden = false
     AND p.price IS NOT NULL
   ORDER BY p.created_at, p.id
   LIMIT 1;
  PERFORM set_config('b2b.product_um', COALESCE(v_prod_um::text, ''), false);

  SELECT p.id INTO v_prod_dois
    FROM public.products p
   WHERE p.company_id = v_dois
     AND p.hidden = false
     AND p.price IS NOT NULL
   ORDER BY p.created_at, p.id
   LIMIT 1;
  PERFORM set_config('b2b.product_dois', COALESCE(v_prod_dois::text, ''), false);

  -- 1.3 Dois lojistas (perfil global ativo, com usuario do Auth) que NAO sao
  --     membros das distribuidoras usadas no teste.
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
  RAISE NOTICE '[b2b] Produto Um=% | Produto Dois=%',
    COALESCE(v_prod_um::text, '(ausente)'),
    COALESCE(v_prod_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] Lojista A=% | Lojista B=%',
    COALESCE(v_user_a::text, '(ausente)'),
    COALESCE(v_user_b::text, '(ausente)');
END $fix$;

-- -----------------------------------------------------------------------------
-- 2) AJUDANTES (SECURITY DEFINER: preparam/consultam o cenario DENTRO da
--    transacao do teste, que e revertida no ROLLBACK)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.b2b7_profile(p_user uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT cp.id FROM public.customer_profiles cp WHERE cp.user_id = p_user LIMIT 1;
$$;

-- Linha bruta do cadastro global (ignora o RLS do ator) — para conferir que
-- `status`, `email` e `user_id` nao foram alterados.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_profile_row(p_user uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(cp) FROM public.customer_profiles cp WHERE cp.user_id = p_user LIMIT 1;
$$;

-- Cadastro comercial do lojista na distribuidora (id ou NULL).
CREATE OR REPLACE FUNCTION pg_temp.b2b7_customer(p_company uuid, p_profile uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT c.id FROM public.customers c
   WHERE c.company_id = p_company AND c.customer_profile_id = p_profile
   LIMIT 1;
$$;

-- Garante o cadastro comercial do lojista na distribuidora + uma lista de
-- precos exclusiva dele (desconto de 10%), para que o preco efetivo seja
-- diferente do preco de catalogo (o teste de vazamento precisa disso).
CREATE OR REPLACE FUNCTION pg_temp.b2b7_commercial(
  p_company uuid,
  p_profile uuid,
  p_name    text,
  p_percent numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_customer uuid;
  v_list    uuid;
BEGIN
  SELECT c.id INTO v_customer
    FROM public.customers c
   WHERE c.company_id = p_company AND c.customer_profile_id = p_profile
   LIMIT 1;

  IF v_customer IS NULL THEN
    INSERT INTO public.customers (company_id, name, customer_profile_id, customer_type, status)
    VALUES (p_company, p_name, p_profile, 'PJ', 'active')
    RETURNING id INTO v_customer;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'price_lists' AND column_name = 'adjustment_type'
  ) THEN
    INSERT INTO public.price_lists (company_id, name, is_default, adjustment_type, adjustment_percent)
    VALUES (p_company, 'B2B E7 ' || substr(md5(random()::text), 1, 8), false, 'DECREASE', p_percent)
    RETURNING id INTO v_list;
  ELSE
    SELECT pl.id INTO v_list
      FROM public.price_lists pl
     WHERE pl.company_id = p_company AND pl.is_default = true
     ORDER BY pl.created_at
     LIMIT 1;
  END IF;

  UPDATE public.customers SET price_list_id = v_list WHERE id = v_customer;
END $$;

-- Garante estoque suficiente (produto com estoque NULL e preservado: o
-- backend o libera). Revertido pelo ROLLBACK do teste.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_ensure_stock(p_product uuid, p_min numeric)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  UPDATE public.products p
     SET stock = p_min
   WHERE p.id = p_product
     AND p.stock IS NOT NULL
     AND p.stock < p_min;
$$;

-- Prepara o lojista nas duas distribuidoras: limpa carrinhos, reconcilia o
-- cadastro comercial e (re)cria os relacionamentos comerciais.
-- Todo relacionamento NASCE `pending` (guarda do banco) e a mudanca de
-- status e um UPDATE explicito — o teste nao cria aprovacao automatica.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_prepare(
  p_user        uuid,
  p_um          uuid,
  p_dois        uuid,
  p_status_um   text,
  p_status_dois text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_profile uuid;
  v_name    text;
  v_link    uuid;
BEGIN
  SELECT cp.id, COALESCE(cp.company_name, cp.name, 'Cliente B2B')
    INTO v_profile, v_name
    FROM public.customer_profiles cp
   WHERE cp.user_id = p_user;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Lojista sem perfil global: %', p_user;
  END IF;

  -- As decisoes feitas pelo preparo do teste ficam com `decided_by` valido
  -- (o proprio lojista do cenario, apenas dentro da transacao revertida).
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);

  -- Zera os carrinhos anteriores deste lojista nas duas distribuidoras.
  DELETE FROM public.buyer_cart_items ci
   WHERE ci.cart_id IN (
     SELECT c.id
       FROM public.buyer_carts c
      WHERE c.customer_profile_id = v_profile
        AND c.company_id IN (p_um, p_dois));

  DELETE FROM public.buyer_carts c
   WHERE c.customer_profile_id = v_profile
     AND c.company_id IN (p_um, p_dois);

  -- Limpa apenas os vinculos deste lojista (dentro da transacao do teste).
  DELETE FROM public.distributor_customers dc
   WHERE dc.customer_id = v_profile
     AND dc.company_id IN (p_um, p_dois);

  -- Cadastro comercial + lista de precos do lojista em cada distribuidora.
  IF p_um IS NOT NULL THEN
    PERFORM pg_temp.b2b7_commercial(p_um, v_profile, v_name, 10);
  END IF;
  IF p_dois IS NOT NULL THEN
    PERFORM pg_temp.b2b7_commercial(p_dois, v_profile, v_name, 10);
  END IF;

  IF p_um IS NOT NULL AND p_status_um IS NOT NULL AND p_status_um <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_um, v_profile)
    RETURNING id INTO v_link;
    IF p_status_um <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_status_um::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
    UPDATE public.distributor_customers
       SET linked_customer_id = pg_temp.b2b7_customer(p_um, v_profile)
     WHERE id = v_link
       AND linked_customer_id IS NULL;
  END IF;

  IF p_dois IS NOT NULL AND p_status_dois IS NOT NULL AND p_status_dois <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_dois, v_profile)
    RETURNING id INTO v_link;
    IF p_status_dois <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_status_dois::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
    UPDATE public.distributor_customers
       SET linked_customer_id = pg_temp.b2b7_customer(p_dois, v_profile)
     WHERE id = v_link
       AND linked_customer_id IS NULL;
  END IF;

  PERFORM pg_temp.b2b7_ensure_stock(nullif(current_setting('b2b.product_um', true), '')::uuid, 50);
  PERFORM pg_temp.b2b7_ensure_stock(nullif(current_setting('b2b.product_dois', true), '')::uuid, 50);
END $$;

-- Muda APENAS o status do vinculo (mantem carrinho e cadastro comercial).
-- Usado para simular a mudanca de situacao comercial sem apagar o cenario.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_set_status(
  p_company uuid,
  p_profile uuid,
  p_status  text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_link uuid;
BEGIN
  SELECT dc.id INTO v_link
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company
     AND dc.customer_id = p_profile
   LIMIT 1;

  IF v_link IS NULL THEN
    RAISE EXCEPTION 'Vinculo inexistente entre o lojista e a distribuidora %.', p_company;
  END IF;

  UPDATE public.distributor_customers
     SET status = p_status::public.distributor_customer_status
   WHERE id = v_link;
END $$;

-- Total "de catalogo" do carrinho aberto do lojista (ignora o RLS do ator).
-- Serve de referencia para provar que o valor comercial EXISTE no banco e
-- que o portal NAO o expoe quando o vinculo nao esta aprovado.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_cart_total(p_company uuid, p_user uuid)
RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT COALESCE(sum(ci.quantity * COALESCE(p.price, 0)), 0)::numeric
    FROM public.buyer_cart_items ci
    JOIN public.buyer_carts c ON c.id = ci.cart_id
    JOIN public.products p ON p.id = ci.product_id
   WHERE c.company_id = p_company
     AND c.customer_profile_id = pg_temp.b2b7_profile(p_user)
     AND c.status = 'open';
$$;

-- Quantos pedidos B2B o lojista tem na distribuidora (linha de base).
CREATE OR REPLACE FUNCTION pg_temp.b2b7_count_quotes(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer
    FROM public.quotes q
   WHERE q.company_id = p_company
     AND q.origin = 'B2B'
     AND q.deleted_at IS NULL
     AND q.buyer_customer_profile_id = pg_temp.b2b7_profile(p_user);
$$;

-- Quantos pedidos B2B o lojista tem em TODAS as distribuidoras.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_count_all_quotes(p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer
    FROM public.quotes q
   WHERE q.origin = 'B2B'
     AND q.deleted_at IS NULL
     AND q.buyer_customer_profile_id = pg_temp.b2b7_profile(p_user);
$$;

-- Quantos vinculos o lojista tem numa distribuidora, em um status (leitura
-- bruta). A contagem e restrita a distribuidora do cenario: um lojista real
-- pode ter vinculos com outras distribuidoras, e isso nao e falha.
CREATE OR REPLACE FUNCTION pg_temp.b2b7_count_links(
  p_user    uuid,
  p_company uuid,
  p_status  text
)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer
    FROM public.distributor_customers dc
   WHERE dc.customer_id = pg_temp.b2b7_profile(p_user)
     AND dc.company_id = p_company
     AND dc.status::text = p_status;
$$;

-- =============================================================================
-- T01 — Isolamento: o portal mostra SOMENTE os dados do lojista autenticado
-- =============================================================================
BEGIN;
DO $s$
DECLARE
  v_a uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_b uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_a IS NOT NULL AND v_b IS NOT NULL THEN
    -- Lojista A: aprovado nas duas distribuidoras, com carrinho na Um.
    PERFORM pg_temp.b2b7_prepare(
      v_a,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
    -- Lojista B: aprovado APENAS na Distribuidora Um (mesma distribuidora do A).
    PERFORM pg_temp.b2b7_prepare(
      v_b,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'none');
  END IF;
END $s$;
DO $t$
DECLARE
  v_a      uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_b      uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois   uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_rel_um integer;
  v_rel_dois integer;
  v_carts  integer;
  v_sum    jsonb;
  v_erro   text;
BEGIN
  IF v_a IS NULL OR v_b IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T01] SKIP — faltam fixtures (lojistas A e B / Distribuidora Um / produto).';
    RETURN;
  END IF;

  ------------------------------------------------------------------
  -- Lojista A (papel `authenticated`)
  ------------------------------------------------------------------
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_a, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);

  -- Contagens restritas as duas distribuidoras do cenario.
  SELECT count(*) FILTER (WHERE company_id = v_um),
         count(*) FILTER (WHERE company_id = v_dois)
    INTO v_rel_um, v_rel_dois
    FROM public.b2b_my_relationships();

  IF v_rel_um <> 1 OR v_rel_dois <> 1 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T01] FAIL — o lojista A viu % vinculo(s) na Um e % na Dois (esperado 1 e 1).',
      v_rel_um, v_rel_dois;
    RETURN;
  END IF;

  SELECT count(*) FILTER (WHERE company_id = v_um) INTO v_carts
    FROM public.b2b_my_carts();
  IF v_carts <> 1 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T01] FAIL — o lojista A viu % carrinho(s) na Um (esperado 1).', v_carts;
    RETURN;
  END IF;

  SELECT public.b2b_my_summary() INTO v_sum;
  IF COALESCE((v_sum->'distributors'->>'approved')::integer, 0) < 2 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T01] FAIL — o resumo do lojista A nao contou as 2 distribuidoras aprovadas.';
    RETURN;
  END IF;

  ------------------------------------------------------------------
  -- Lojista B (mesma distribuidora, dados diferentes)
  ------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_b, 'role', 'authenticated')::text, true);

  BEGIN
    SELECT count(*) FILTER (WHERE company_id = v_um),
           count(*) FILTER (WHERE company_id = v_dois)
      INTO v_rel_um, v_rel_dois
      FROM public.b2b_my_relationships();

    IF v_rel_um <> 1 OR v_rel_dois <> 0 THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T01] FAIL — o lojista B viu % vinculo(s) na Um e % na Dois (esperado 1 e 0).',
        v_rel_um, v_rel_dois;
      RETURN;
    END IF;

    -- O carrinho do lojista A NAO pode aparecer para o lojista B.
    SELECT count(*) FILTER (WHERE company_id = v_um) INTO v_carts
      FROM public.b2b_my_carts();
    IF v_carts <> 0 THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T01] FAIL — o lojista B enxergou o carrinho do lojista A (% carrinho(s)).', v_carts;
      RETURN;
    END IF;

    SELECT public.b2b_my_summary() INTO v_sum;
    IF COALESCE((v_sum->'distributors'->>'approved')::integer, 0) < 1 THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T01] FAIL — o resumo do lojista B nao contou a distribuidora aprovada.';
      RETURN;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T01] FAIL — erro ao consultar o portal do lojista B: %', v_erro;
    RETURN;
  END;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T01] PASS — isolamento: A enxerga 2 distribuidoras e o proprio carrinho; B enxerga 1 distribuidora e nenhum carrinho alheio.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — Carrinhos separados por distribuidora, com total calculado no servidor
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois   uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prodd  uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_cart_um uuid;
  v_cart_dois uuid;
  v_total_um   numeric;
  v_total_dois numeric;
  v_oficial_um numeric;
  v_oficial_dois numeric;
  v_erro text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_prod IS NULL OR v_prodd IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] SKIP — faltam fixtures (lojista A / duas distribuidoras / produtos).';
    RETURN;
  END IF;

  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  BEGIN
    v_cart_um   := public.b2b_cart_add_item(v_um, v_prod, 2);
    v_cart_dois := public.b2b_cart_add_item(v_dois, v_prodd, 3);
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
  END;

  IF v_cart_um IS NULL OR v_cart_dois IS NULL THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — nao foi possivel montar os dois carrinhos (erro: %).',
      COALESCE(v_erro, '(sem erro)');
    RETURN;
  END IF;

  IF v_cart_um = v_cart_dois THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — as duas distribuidoras compartilham o mesmo carrinho.';
    RETURN;
  END IF;

  -- (a) DOIS carrinhos, um por distribuidora, com os ids do backend.
  IF (SELECT count(*) FROM public.b2b_my_carts()) <> 2 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o portal nao listou um carrinho por distribuidora.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.b2b_my_carts()
              WHERE company_id = v_um AND cart_id IS DISTINCT FROM v_cart_um) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o carrinho da Distribuidora Um nao bate com o do backend.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.b2b_my_carts()
              WHERE company_id = v_dois AND cart_id IS DISTINCT FROM v_cart_dois) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o carrinho da Distribuidora Dois nao bate com o do backend.';
    RETURN;
  END IF;

  -- (b) Os itens NAO se misturam entre as distribuidoras.
  IF EXISTS (SELECT 1 FROM public.b2b_my_carts()
              WHERE company_id = v_um AND item_count <> 1) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o carrinho da Um nao tem exatamente 1 item.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.b2b_my_carts()
              WHERE company_id = v_dois AND item_count <> 1) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o carrinho da Dois nao tem exatamente 1 item.';
    RETURN;
  END IF;

  -- (c) O TOTAL do portal e o total do carrinho oficial (mesmo preco do backend).
  SELECT total INTO v_total_um   FROM public.b2b_my_carts() WHERE company_id = v_um;
  SELECT total INTO v_total_dois FROM public.b2b_my_carts() WHERE company_id = v_dois;

  SELECT COALESCE(sum(quantity * effective_price), 0) INTO v_oficial_um
    FROM public.b2b_cart_get(v_um);
  SELECT COALESCE(sum(quantity * effective_price), 0) INTO v_oficial_dois
    FROM public.b2b_cart_get(v_dois);

  IF round(v_total_um, 2) IS DISTINCT FROM round(v_oficial_um, 2) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — total do portal na Um (%) difere do carrinho oficial (%).',
      v_total_um, v_oficial_um;
    RETURN;
  END IF;

  IF round(v_total_dois, 2) IS DISTINCT FROM round(v_oficial_dois, 2) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — total do portal na Dois (%) difere do carrinho oficial (%).',
      v_total_dois, v_oficial_dois;
    RETURN;
  END IF;

  IF v_total_um <= 0 OR v_total_dois <= 0 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T02] FAIL — o total do carrinho nao foi calculado no servidor.';
    RETURN;
  END IF;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T02] PASS — carrinhos separados por distribuidora, com totais do servidor: Um=% | Dois=%.',
    v_total_um, v_total_dois;
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Sem vazamento de preco/total comercial sem vinculo aprovado
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'none');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_profile uuid;
  v_real    numeric;
  v_status  text;
  v_erro    text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  -- [BRUTO] Os ajudantes `pg_temp` exigem o papel do dono da sessao.
  v_profile := pg_temp.b2b7_profile(v_user);

  -- [LOJISTA] Papel `authenticated` + claims do lojista.
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- Carrinho montado enquanto o vinculo estava aprovado.
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 4);

  -- [BRUTO] Referencia do valor comercial no banco + bloqueio do vinculo.
  EXECUTE 'RESET ROLE';
  v_real := pg_temp.b2b7_cart_total(v_um, v_user);

  IF v_real IS NULL OR v_real <= 0 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o cenario nao produziu um valor comercial de referencia.';
    RETURN;
  END IF;

  -- O vinculo e BLOQUEADO pela distribuidora (decisao explicita).
  -- O carrinho permanece intacto: e o valor que nao pode vazar.
  BEGIN
    PERFORM pg_temp.b2b7_set_status(v_um, v_profile, 'blocked');
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — nao foi possivel simular o bloqueio (erro: %).', v_erro;
    RETURN;
  END IF;

  -- [LOJISTA] Volta ao papel do lojista para as verificacoes de exposicao.
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- (a) "Minhas Distribuidoras" NAO expoe o total do carrinho.
  SELECT status INTO v_status
    FROM public.b2b_my_relationships() r
   WHERE r.company_id = v_um;

  IF v_status IS DISTINCT FROM 'blocked' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o vinculo bloqueado nao aparece com status blocked (%).',
      COALESCE(v_status, '(ausente)');
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.b2b_my_relationships() r
              WHERE r.company_id = v_um AND r.cart_total <> 0) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o portal expoe o total do carrinho de um vinculo bloqueado.';
    RETURN;
  END IF;

  -- (b) "Meus Carrinhos" NAO lista a distribuidora sem vinculo aprovado.
  IF EXISTS (SELECT 1 FROM public.b2b_my_carts() WHERE company_id = v_um) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o carrinho de um vinculo bloqueado apareceu em Meus Carrinhos.';
    RETURN;
  END IF;

  -- (c) O RESUMO nao soma o carrinho bloqueado.
  IF EXISTS (
    SELECT 1
      FROM jsonb_each(public.b2b_my_summary() -> 'carts') e
     WHERE (e.value::text)::numeric <> 0
  ) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o resumo ainda contabiliza o carrinho bloqueado.';
    RETURN;
  END IF;

  -- (d) A funcao de preco protegido NAO e executavel pelo lojista.
  BEGIN
    PERFORM public.b2b_effective_price(v_um, v_profile, v_prod);
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T03] FAIL — o lojista conseguiu executar b2b_effective_price diretamente.';
    RETURN;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- comportamento esperado
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    IF v_erro NOT ILIKE '%permission denied%' THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T03] FAIL — erro inesperado ao chamar b2b_effective_price: %', v_erro;
      RETURN;
    END IF;
  END;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T03] PASS — sem vazamento: vinculo bloqueado nao expoe o total (% no banco, 0 exposto), carrinho nao listado e preco protegido inacessivel.',
    v_real;
END $t$;
ROLLBACK;

-- =============================================================================
-- T04 — "Meu Cadastro": leitura, atualizacao segura e campos protegidos
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_antes  jsonb;
  v_depois jsonb;
  v_lido   jsonb;
  v_erro   text;
BEGIN
  IF v_user IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] SKIP — falta a fixture (lojista A).';
    RETURN;
  END IF;

  -- [BRUTO] Linha bruta do cadastro antes da atualizacao.
  v_antes := pg_temp.b2b7_profile_row(v_user);

  -- [LOJISTA]
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Leitura do cadastro.
  SELECT to_jsonb(p) INTO v_lido
    FROM public.b2b_my_profile() p;
  IF v_lido IS NULL THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — b2b_my_profile nao devolveu o cadastro.';
    RETURN;
  END IF;
  IF v_lido->>'id' IS DISTINCT FROM v_antes->>'id' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — b2b_my_profile devolveu outro cadastro.';
    RETURN;
  END IF;

  -- (b) Atualizacao dos campos PERMITIDOS.
  BEGIN
    PERFORM public.b2b_update_my_profile(
      'Responsavel de Compras E7',
      'Lojista E7 Ltda',
      '11 4000-0007',
      '00000000000107',
      'PJ');
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — b2b_update_my_profile falhou: %', v_erro;
    RETURN;
  END IF;

  -- [BRUTO] Linha bruta do cadastro depois da atualizacao.
  EXECUTE 'RESET ROLE';
  v_depois := pg_temp.b2b7_profile_row(v_user);

  IF v_depois->>'name' IS DISTINCT FROM 'Responsavel de Compras E7' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o nome nao foi atualizado.';
    RETURN;
  END IF;
  IF v_depois->>'company_name' IS DISTINCT FROM 'Lojista E7 Ltda' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — a razao social nao foi atualizada.';
    RETURN;
  END IF;
  IF v_depois->>'phone' IS DISTINCT FROM '11 4000-0007' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o telefone nao foi atualizado.';
    RETURN;
  END IF;
  IF v_depois->>'document' IS DISTINCT FROM '00000000000107' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o documento nao foi atualizado.';
    RETURN;
  END IF;
  IF v_depois->>'customer_type' IS DISTINCT FROM 'PJ' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o tipo de cliente nao foi atualizado.';
    RETURN;
  END IF;

  -- (c) Os campos PROTEGIDOS permanecem intactos.
  IF v_depois->>'status' IS DISTINCT FROM v_antes->>'status' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o status global do lojista foi alterado.';
    RETURN;
  END IF;
  IF v_depois->>'email' IS DISTINCT FROM v_antes->>'email' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o e-mail global do lojista foi alterado.';
    RETURN;
  END IF;
  IF v_depois->>'user_id' IS DISTINCT FROM v_antes->>'user_id' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o vinculo com a autenticacao foi alterado.';
    RETURN;
  END IF;

  -- (d) O lojista NAO consegue alterar `status` direto na tabela.
  --     Exige o papel `authenticated` (o dono da sessao conseguiria).
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    UPDATE public.customer_profiles
       SET status = 'blocked'
     WHERE user_id = v_user;
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o lojista alterou `status` direto na tabela.';
    RETURN;
  EXCEPTION WHEN insufficient_privilege THEN
    NULL; -- comportamento esperado (UPDATE somente por coluna)
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    IF v_erro NOT ILIKE '%permission denied%' AND v_erro NOT ILIKE '%row-level security%' THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T04] FAIL — erro inesperado ao tentar alterar `status`: %', v_erro;
      RETURN;
    END IF;
  END;

  -- [BRUTO] O `status` nao pode ter mudado.
  EXECUTE 'RESET ROLE';
  IF (pg_temp.b2b7_profile_row(v_user)->>'status') IS DISTINCT FROM (v_antes->>'status') THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T04] FAIL — o `status` foi alterado apesar da protecao.';
    RETURN;
  END IF;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T04] PASS — cadastro: campos permitidos gravados, status/e-mail/user_id intactos e UPDATE direto bloqueado.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — O resumo do portal e coerente com as listas
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois   uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prodd  uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_sum    jsonb;
  v_rel    integer;
  v_carts  integer;
  v_aprov  integer;
  v_pend   integer;
  v_rej    integer;
  v_bloq   integer;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_prod IS NULL OR v_prodd IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] SKIP — faltam fixtures (lojista A / duas distribuidoras / produtos).';
    RETURN;
  END IF;

  -- [LOJISTA]
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  PERFORM public.b2b_cart_add_item(v_dois, v_prodd, 3);

  -- [BRUTO] A distribuidora Dois passa a PENDENTE com o carrinho montado: e o
  -- cenario em que o carrinho existe mas nao pode ser mostrado.
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.b2b7_set_status(v_dois, pg_temp.b2b7_profile(v_user), 'pending');

  -- [LOJISTA] De volta ao papel do lojista para conferir a exposicao.
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.b2b_my_summary() INTO v_sum;

  -- (a) Contagem de distribuidoras por status bate com a lista.
  SELECT count(*) FILTER (WHERE status = 'approved')::integer,
         count(*) FILTER (WHERE status = 'pending')::integer,
         count(*) FILTER (WHERE status = 'rejected')::integer,
         count(*) FILTER (WHERE status = 'blocked')::integer,
         count(*)::integer
    INTO v_aprov, v_pend, v_rej, v_bloq, v_rel
    FROM public.b2b_my_relationships();

  IF (v_sum->'distributors'->>'approved')::integer IS DISTINCT FROM v_aprov
     OR (v_sum->'distributors'->>'pending')::integer IS DISTINCT FROM v_pend
     OR (v_sum->'distributors'->>'rejected')::integer IS DISTINCT FROM v_rej
     OR (v_sum->'distributors'->>'blocked')::integer IS DISTINCT FROM v_bloq
     OR (v_sum->'distributors'->>'total')::integer IS DISTINCT FROM v_rel THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — o resumo de distribuidoras nao bate com a lista (resumo % / lista %).',
      v_sum->'distributors', v_rel;
    RETURN;
  END IF;

  -- (b) Contagem de carrinhos bate com a lista.
  SELECT count(*) INTO v_carts FROM public.b2b_my_carts();
  IF (v_sum->'carts'->>'count')::integer IS DISTINCT FROM v_carts THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — o resumo de carrinhos (%) nao bate com a lista (%).',
      v_sum->'carts'->>'count', v_carts;
    RETURN;
  END IF;

  IF (v_sum->'carts'->>'items')::numeric IS DISTINCT FROM (
       SELECT COALESCE(sum(quantity_total), 0) FROM public.b2b_my_carts()
     ) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — o total de itens do carrinho no resumo nao bate com a lista.';
    RETURN;
  END IF;

  IF (v_sum->'carts'->>'total')::numeric IS DISTINCT FROM (
       SELECT COALESCE(sum(total), 0) FROM public.b2b_my_carts()
     ) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — o total financeiro dos carrinhos no resumo nao bate com a lista.';
    RETURN;
  END IF;

  -- (c) O carrinho da distribuidora PENDENTE nao entra no resumo nem na lista.
  IF EXISTS (SELECT 1 FROM public.b2b_my_carts() WHERE company_id = v_dois) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — a distribuidora pendente apareceu em Meus Carrinhos.';
    RETURN;
  END IF;

  IF v_carts <> 1 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T05] FAIL — o lojista viu % carrinho(s) (esperado 1, somente da distribuidora aprovada).',
      v_carts;
    RETURN;
  END IF;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T05] PASS — resumo coerente: % distribuidora(s) (aprovadas % / pendentes %), % carrinho(s) listado(s).',
    v_rel, v_aprov, v_pend, v_carts;
END $t$;
ROLLBACK;

-- =============================================================================
-- T06 — Regra de solicitacao de acesso (rejeitado sim, bloqueado nao)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'rejected', 'blocked');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois   uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_can    boolean;
  v_status text;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] SKIP — faltam fixtures (lojista A / duas distribuidoras).';
    RETURN;
  END IF;

  -- [LOJISTA]
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Rejeitado: pode solicitar de novo.
  SELECT can_request INTO v_can
    FROM public.b2b_my_relationships() WHERE company_id = v_um;
  IF v_can IS DISTINCT FROM true THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — o vinculo rejeitado nao habilitou a nova solicitacao (can_request=%).',
      COALESCE(v_can::text, 'null');
    RETURN;
  END IF;

  -- (b) Bloqueado: nao pode solicitar de novo.
  SELECT can_request INTO v_can
    FROM public.b2b_my_relationships() WHERE company_id = v_dois;
  IF v_can IS DISTINCT FROM false THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — o vinculo bloqueado habilitou a solicitacao (can_request=%).',
      COALESCE(v_can::text, 'null');
    RETURN;
  END IF;

  -- (c) A solicitacao reabre o MESMO vinculo como pendente (sem duplicar).
  BEGIN
    PERFORM public.b2b_request_distributor_access(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — a solicitacao de acesso falhou: %', v_erro;
    RETURN;
  END IF;

  SELECT status INTO v_status
    FROM public.b2b_my_relationships() WHERE company_id = v_um;
  IF v_status IS DISTINCT FROM 'pending' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — a solicitacao nao reabriu o vinculo como pendente (%).',
      COALESCE(v_status, '(ausente)');
    RETURN;
  END IF;

  -- [BRUTO] O vinculo rejeitado nao pode continuar existindo.
  EXECUTE 'RESET ROLE';
  IF pg_temp.b2b7_count_links(v_user, v_um, 'rejected') <> 0 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — o vinculo rejeitado nao foi substituido pelo pendente.';
    RETURN;
  END IF;

  -- (d) Bloqueado: a solicitacao e recusada pelo banco.
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    PERFORM public.b2b_request_distributor_access(v_dois);
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T06] FAIL — o lojista conseguiu solicitar acesso a um vinculo bloqueado.';
    RETURN;
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
    IF v_erro NOT ILIKE '%bloqueado%' THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T06] FAIL — erro inesperado na solicitacao de vinculo bloqueado: %', v_erro;
      RETURN;
    END IF;
  END;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T06] PASS — regra de solicitacao: rejeitado pode solicitar de novo (reabre como pendente), bloqueado nao.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — O pedido finalizado aparece no resumo e na contagem da distribuidora
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_quote  uuid;
  v_antes  integer;
  v_depois integer;
  v_total_quotes integer;
  v_sum    jsonb;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  -- [BRUTO] Linha de base dos pedidos (leitura sem o RLS do ator).
  v_antes := pg_temp.b2b7_count_quotes(v_um, v_user);

  -- [LOJISTA]
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
    SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, 'pedido de teste E7') o;
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
  END;

  IF v_quote IS NULL THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] FAIL — nao foi possivel finalizar o pedido (erro: %).',
      COALESCE(v_erro, '(sem erro)');
    RETURN;
  END IF;

  -- [BRUTO] Contagem depois do pedido (papel do dono da sessao).
  EXECUTE 'RESET ROLE';
  v_depois := pg_temp.b2b7_count_quotes(v_um, v_user);
  v_total_quotes := pg_temp.b2b7_count_all_quotes(v_user);

  -- [LOJISTA] De volta ao papel do lojista para conferir a exposicao.
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- (a) A contagem de pedidos da distribuidora subiu.
  IF v_depois <> v_antes + 1 THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] FAIL — o pedido nao foi gravado para o lojista.';
    RETURN;
  END IF;

  IF (SELECT order_count FROM public.b2b_my_relationships() WHERE company_id = v_um)
       IS DISTINCT FROM v_depois THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] FAIL — o contador de pedidos da distribuidora nao bate com o banco.';
    RETURN;
  END IF;

  -- (b) O resumo de pedidos reflete o novo pedido.
  SELECT public.b2b_my_summary() INTO v_sum;
  IF (v_sum->'orders'->>'total')::integer IS DISTINCT FROM v_total_quotes THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] FAIL — o total de pedidos do resumo nao bate com o banco.';
    RETURN;
  END IF;

  -- (c) O pedido aparece na lista consolidada com a distribuidora identificada.
  IF NOT EXISTS (
    SELECT 1 FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 100, 0)
     WHERE id = v_quote
       AND distributor_name IS NOT NULL
       AND company_id = v_um
  ) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T07] FAIL — o pedido nao aparece na lista consolidada com a distribuidora identificada.';
    RETURN;
  END IF;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T07] PASS — pedido finalizado aparece na lista consolidada, no contador da distribuidora e no resumo.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T08 — Dados de exibicao das distribuidoras, sem duplicar vinculos
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b7_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'pending');
  END IF;
END $s$;
DO $t$
DECLARE
  v_user  uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um    uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois  uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_store_um boolean;
  v_linha record;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL THEN
    PERFORM set_config('b2b7.skipped', (COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T08] SKIP — faltam fixtures (lojista A / duas distribuidoras).';
    RETURN;
  END IF;

  -- [BRUTO] A loja habilitada vem da empresa. A leitura e feita no papel do
  -- dono da sessao: o lojista nao tem acesso direto a `public.companies`.
  EXECUTE 'RESET ROLE';
  SELECT c.store_enabled INTO v_store_um
    FROM public.companies c
   WHERE c.id = v_um;

  -- [LOJISTA]
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Cada linha traz os dados de exibicao do cartao.
  FOR v_linha IN
    SELECT r.* FROM public.b2b_my_relationships() r
  LOOP
    IF v_linha.name IS NULL OR btrim(v_linha.name) = '' THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T08] FAIL — o cartao da distribuidora % esta sem nome.', v_linha.company_id;
      RETURN;
    END IF;
    IF v_linha.slug IS NULL OR btrim(v_linha.slug) = '' THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T08] FAIL — o cartao da distribuidora % esta sem slug (link da loja).', v_linha.company_id;
      RETURN;
    END IF;
    IF v_linha.status IS NULL
       OR v_linha.status NOT IN ('approved', 'pending', 'rejected', 'blocked') THEN
      PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[b2b][T08] FAIL — o vinculo com % tem status invalido (%).',
        v_linha.company_id, COALESCE(v_linha.status, '(nulo)');
      RETURN;
    END IF;
  END LOOP;

  -- (b) Os status batem com o que o banco gravou.
  IF (SELECT status FROM public.b2b_my_relationships() WHERE company_id = v_um)
       IS DISTINCT FROM 'approved' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T08] FAIL — a distribuidora aprovada nao aparece como aprovada.';
    RETURN;
  END IF;

  IF (SELECT status FROM public.b2b_my_relationships() WHERE company_id = v_dois)
       IS DISTINCT FROM 'pending' THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T08] FAIL — a distribuidora pendente nao aparece como pendente.';
    RETURN;
  END IF;

  -- (c) A loja habilitada vem da empresa (identidade visual preservada).
  IF (SELECT store_enabled FROM public.b2b_my_relationships() WHERE company_id = v_um)
       IS DISTINCT FROM v_store_um THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T08] FAIL — o indicador de loja habilitada nao veio da empresa.';
    RETURN;
  END IF;

  -- (d) Nenhum vinculo duplicado por distribuidora.
  IF EXISTS (
    SELECT 1
      FROM public.b2b_my_relationships() r
     GROUP BY r.company_id
    HAVING count(*) > 1
  ) THEN
    PERFORM set_config('b2b7.failed', (COALESCE(NULLIF(current_setting('b2b7.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[b2b][T08] FAIL — o portal listou o mesmo vinculo mais de uma vez.';
    RETURN;
  END IF;

  PERFORM set_config('b2b7.passed', (COALESCE(NULLIF(current_setting('b2b7.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[b2b][T08] PASS — cartoes de distribuidora com nome, slug, status e loja habilitada corretos, sem duplicidade.';
END $t$;
ROLLBACK;

-- -----------------------------------------------------------------------------
-- RESUMO
-- -----------------------------------------------------------------------------
SELECT COALESCE(NULLIF(current_setting('b2b7.passed',  true), ''), '0')::int AS testes_aprovados,
       COALESCE(NULLIF(current_setting('b2b7.failed',  true), ''), '0')::int AS testes_reprovados,
       COALESCE(NULLIF(current_setting('b2b7.skipped', true), ''), '0')::int AS testes_ignorados,
       8 AS testes_previstos;
