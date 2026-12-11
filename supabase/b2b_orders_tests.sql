-- =============================================================================
-- ETAPA 6 — TESTES DE PEDIDOS B2B E HISTÓRICO DE COMPRAS
-- =============================================================================
-- Arquivo : supabase/b2b_orders_tests.sql
-- Objetivo: provar, no próprio banco, que
--   (T01) a FINALIZAÇÃO é transacional: valida usuário, perfil, vínculo,
--          distribuidora, produto/estoque, preço e condições comerciais, cria
--          o pedido e os itens, gera o número, registra data/hora e converte
--          o carrinho (com o total calculado no backend);
--   (T02) a DUPLICIDADE de finalização é bloqueada (a 2ª chamada devolve o
--          MESMO pedido; não nasce pedido duplicado);
--   (T03) o HISTÓRICO é imutável: item, pedido, valores e condições
--          comerciais confirmados não podem ser alterados nem excluídos —
--          nem pela própria distribuidora;
--   (T04) alteração POSTERIOR no cadastro do produto não modifica o pedido
--          anterior (snapshot congelado);
--   (T05) valores e condições comerciais confirmados são imutáveis e o status
--          só muda pelo fluxo B2B (lixeira e status fora do fluxo bloqueados);
--   (T06) pedido B2B só nasce pela finalização (INSERT direto bloqueado) e
--          itens não podem ser acrescentados depois;
--   (T07) o FLUXO DE STATUS funciona (enviado -> recebido -> em análise ->
--          aprovado -> separação -> faturado -> envio -> concluído) e cada
--          alteração é registrada com o RESPONSÁVEL;
--   (T08) a PERMISSÃO da distribuidora é exigida (`create_orders`) e as
--          transições inválidas são recusadas;
--   (T09) o lojista NÃO consulta pedidos de outro lojista;
--   (T10) a distribuidora NÃO consulta pedidos de outra empresa (concorrente)
--          e não altera o pedido alheio;
--   (T11) o PORTAL do lojista filtra por distribuidora, período, status e
--          número do pedido, pagina no banco e abre o detalhe do pedido;
--   (T12) o MESMO LOJISTA compra em DUAS DISTRIBUIDORAS diferentes e vê os
--          dois pedidos em uma única tela, sem misturar os dados.
--
-- -----------------------------------------------------------------------------
-- COMO EXECUTAR
--   1) Aplicar antes TODAS as migrations anteriores e a migration da Etapa 6:
--      20261207160000_b2b_orders_history.sql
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
--   - A limpeza dos carrinhos, a reconciliação do cadastro comercial, a
--     concessão de permissão e os ajustes de estoque são feitos por ajudantes
--     `pg_temp.b2b6_*` (SECURITY DEFINER), DENTRO da transação do teste
--     (revertidos pelo ROLLBACK).
--   - As contagens de pedidos/conversões usam LINHA DE BASE (antes x depois),
--     para não dependerem de dados históricos do lojista escolhido.
--
-- NOTA SOBRE RLS x TRIGGER (importante para ler os resultados)
--   - A RLS **não** levanta erro: uma linha que não passa pela política é
--     simplesmente ignorada (0 linhas afetadas). Por isso as tentativas de
--     ALTERAÇÃO feitas por um ator sem permissão são verificadas por
--     `GET DIAGNOSTICS ... ROW_COUNT` (tem de ser 0).
--   - As exceções (erro) só acontecem quando o ator TEM permissão de
--     escrita e o **trigger** de imutabilidade recusa a operação. Por isso os
--     testes de imutabilidade rodam como o dono da tabela (RLS desligada):
--     provam que a proteção está no DADO, não apenas na interface.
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
  v_um            uuid;
  v_dois          uuid;
  v_membro_um     uuid;
  v_membro_sem_um uuid;
  v_prod_um       uuid;
  v_prod_um2      uuid;
  v_prod_dois     uuid;
  v_user_a        uuid;
  v_user_b        uuid;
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

  -- 1.2 Membro ATIVO da Distribuidora Um COM a permissão `create_orders`
  --     (OWNER, gestor ou permissão explícita) — é quem move o status.
  SELECT m.user_id INTO v_membro_um
    FROM public.memberships m
   WHERE m.company_id = v_um
     AND m.status = 'ACTIVE'
     AND (
          m.role = 'OWNER'
       OR COALESCE((to_jsonb(m)->>'is_manager')::boolean, false)
       OR EXISTS (SELECT 1 FROM public.member_permissions mp
                   WHERE mp.membership_id = m.id
                     AND mp.permission_key = 'create_orders'
                     AND mp.allowed)
     )
   ORDER BY m.created_at, m.id
   LIMIT 1;
  PERFORM set_config('b2b.membro_um', COALESCE(v_membro_um::text, ''), false);

  -- 1.3 Membro ATIVO da Distribuidora Um SEM a permissão `create_orders`
  --     (usado no teste de permissão). Pode não existir: o teste cria um
  --     membro descartável dentro da transação (revertida no ROLLBACK).
  SELECT m.user_id INTO v_membro_sem_um
    FROM public.memberships m
   WHERE m.company_id = v_um
     AND m.status = 'ACTIVE'
     AND m.user_id IS DISTINCT FROM v_membro_um
     AND NOT (
          m.role = 'OWNER'
       OR COALESCE((to_jsonb(m)->>'is_manager')::boolean, false)
       OR EXISTS (SELECT 1 FROM public.member_permissions mp
                   WHERE mp.membership_id = m.id
                     AND mp.permission_key = 'create_orders'
                     AND mp.allowed)
     )
   ORDER BY m.created_at, m.id
   LIMIT 1;
  PERFORM set_config('b2b.membro_sem_um', COALESCE(v_membro_sem_um::text, ''), false);

  -- 1.4 Produtos visíveis (com preço) de cada distribuidora.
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

  -- 1.5 Dois lojistas (perfil global ativo, com usuário do Auth) que NÃO são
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
  RAISE NOTICE '[b2b] Membro Um (com create_orders) = %', COALESCE(v_membro_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Membro Um (sem create_orders) = %', COALESCE(v_membro_sem_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Produto Um=% | Produto Um 2=% | Produto Dois=%',
    COALESCE(v_prod_um::text, '(ausente)'),
    COALESCE(v_prod_um2::text, '(ausente)'),
    COALESCE(v_prod_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] Lojista A=% | Lojista B=%',
    COALESCE(v_user_a::text, '(ausente)'),
    COALESCE(v_user_b::text, '(ausente)');
END $fix$;

-- -----------------------------------------------------------------------------
-- 2) AJUDANTES (SECURITY DEFINER: preparam/consultam o cenário DENTRO da
--    transação do teste, que é revertida no ROLLBACK)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.b2b6_profile(p_user uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT cp.id FROM public.customer_profiles cp WHERE cp.user_id = p_user LIMIT 1;
$$;

-- Preço e SKU de catálogo do produto (leitura ignorando o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_product_price(p_product uuid)
RETURNS numeric
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT p.price FROM public.products p WHERE p.id = p_product;
$$;

CREATE OR REPLACE FUNCTION pg_temp.b2b6_product_sku(p_product uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT p.sku FROM public.products p WHERE p.id = p_product;
$$;

-- Cadastro comercial do lojista na distribuidora (id ou NULL).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_customer(p_company uuid, p_profile uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT c.id FROM public.customers c
   WHERE c.company_id = p_company AND c.customer_profile_id = p_profile
   LIMIT 1;
$$;

-- Garante o cadastro comercial do lojista na distribuidora + uma lista de
-- preços exclusiva dele (desconto de 10%), para que o pedido saia com
-- condições comerciais confirmadas (e com desconto > 0).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_commercial(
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
    VALUES (p_company, 'B2B E6 ' || substr(md5(random()::text), 1, 8), false, 'DECREASE', p_percent)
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

-- Garante estoque suficiente (produto com estoque NULL é preservado: o
-- backend o libera). Revertido pelo ROLLBACK do teste.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_ensure_stock(p_product uuid, p_min numeric)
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
-- Todo relacionamento NASCE `pending` (guarda do banco) e a aprovação é um
-- UPDATE explícito — o teste não cria aprovação automática.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_prepare(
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

  -- As aprovações feitas pelo preparo do teste ficam com `decided_by` válido
  -- (o próprio lojista do cenário, apenas dentro da transação revertida).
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

  -- Limpa apenas os vínculos deste lojista (dentro da transação do teste).
  DELETE FROM public.distributor_customers dc
   WHERE dc.customer_id = v_profile
     AND dc.company_id IN (p_um, p_dois);

  -- Cadastro comercial + lista de preços do lojista em cada distribuidora.
  IF p_um IS NOT NULL THEN
    PERFORM pg_temp.b2b6_commercial(p_um, v_profile, v_name, 10);
  END IF;
  IF p_dois IS NOT NULL THEN
    PERFORM pg_temp.b2b6_commercial(p_dois, v_profile, v_name, 10);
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
       SET linked_customer_id = pg_temp.b2b6_customer(p_um, v_profile)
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
       SET linked_customer_id = pg_temp.b2b6_customer(p_dois, v_profile)
     WHERE id = v_link
       AND linked_customer_id IS NULL;
  END IF;

  PERFORM pg_temp.b2b6_ensure_stock(nullif(current_setting('b2b.product_um', true), '')::uuid, 50);
  PERFORM pg_temp.b2b6_ensure_stock(nullif(current_setting('b2b.product_um2', true), '')::uuid, 50);
  PERFORM pg_temp.b2b6_ensure_stock(nullif(current_setting('b2b.product_dois', true), '')::uuid, 50);
END $$;

-- Estado de UM carrinho específico.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_cart_status(p_cart uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT c.status::text FROM public.buyer_carts c WHERE c.id = p_cart;
$$;

-- Itens do carrinho ABERTO do lojista (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_cart_items(p_company uuid, p_user uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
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
     AND c.customer_profile_id = pg_temp.b2b6_profile(p_user)
     AND c.status = 'open';
$$;

-- Quantos pedidos o lojista já tem na distribuidora (linha de base).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_count_quotes(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer
    FROM public.quotes q
   WHERE q.company_id = p_company
     AND q.buyer_customer_profile_id = pg_temp.b2b6_profile(p_user);
$$;

-- Quantas conversões (carrinho -> pedido) o lojista já tem na distribuidora.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_count_conversions(p_company uuid, p_user uuid)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer
    FROM public.buyer_cart_orders co
   WHERE co.company_id = p_company
     AND co.customer_profile_id = pg_temp.b2b6_profile(p_user);
$$;

-- Cabeçalho do pedido (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_quote(p_quote uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT to_jsonb(q) FROM public.quotes q WHERE q.id = p_quote;
$$;

-- Itens do pedido com o snapshot integral (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_quote_items(p_quote uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object(
               'id', qi.id,
               'product_id', qi.product_id,
               'product_name', qi.product_name,
               'product_sku', qi.product_sku,
               'quantity', qi.quantity,
               'price', qi.price,
               'base_price', qi.base_price,
               'discount', qi.discount,
               'subtotal', qi.subtotal
             ) ORDER BY qi.id
           ),
           '[]'::jsonb
         )
    FROM public.quote_items qi
   WHERE qi.quote_id = p_quote;
$$;

-- Histórico de status do pedido (ignora o RLS do ator).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_history(p_quote uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT COALESCE(
           jsonb_agg(
             jsonb_build_object(
               'from', h.previous_status,
               'to', h.new_status,
               'by', h.changed_by,
               'by_name', h.changed_by_name,
               'at', h.created_at
             ) ORDER BY h.created_at, h.id
           ),
           '[]'::jsonb
         )
    FROM public.quote_status_history h
   WHERE h.quote_id = p_quote;
$$;

-- Garante um membro ATIVO da distribuidora SEM a permissão `create_orders`
-- (vendedor comum). Usado apenas para provar a barreira de permissão.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_member_without_permission(p_company uuid, p_user uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_membership uuid;
BEGIN
  SELECT m.id INTO v_membership
    FROM public.memberships m
   WHERE m.company_id = p_company AND m.user_id = p_user
   LIMIT 1;

  IF v_membership IS NULL THEN
    INSERT INTO public.memberships (user_id, company_id, role, status)
    VALUES (p_user, p_company, 'SELLER', 'ACTIVE')
    RETURNING id INTO v_membership;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'memberships' AND column_name = 'is_manager'
  ) THEN
    UPDATE public.memberships SET is_manager = false WHERE id = v_membership;
  END IF;

  DELETE FROM public.member_permissions
   WHERE membership_id = v_membership AND permission_key = 'create_orders';

  RETURN v_membership;
END $$;

-- Concede (dentro da transação do teste) a permissão `create_orders`.
CREATE OR REPLACE FUNCTION pg_temp.b2b6_grant_create_orders(p_company uuid, p_user uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  INSERT INTO public.member_permissions (membership_id, permission_key, allowed)
  SELECT m.id, 'create_orders', true
    FROM public.memberships m
   WHERE m.company_id = p_company AND m.user_id = p_user
  ON CONFLICT (membership_id, permission_key) DO UPDATE SET allowed = true;
$$;

-- Altera o cadastro do produto DEPOIS do pedido (simula o cadastro vivo).
CREATE OR REPLACE FUNCTION pg_temp.b2b6_change_product(p_product uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  UPDATE public.products p
     SET price = round(COALESCE(p.price, 0) * 2 + 7, 2),
         name = p.name || ' [ALTERADO]'
   WHERE p.id = p_product;
$$;

-- =============================================================================
-- T01 — Finalização transacional: pedido, itens, número, data/hora e conversão
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_cart    uuid;
  v_quote   uuid;
  v_number  integer;
  v_total   numeric;
  v_count   integer;
  v_preco_carrinho numeric;
  v_preco_item    numeric;
  v_base    numeric;
  v_sku     text;
  v_head    jsonb;
  v_itens   jsonb;
  v_item    jsonb;
  v_soma    numeric;
  v_pedidos integer;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T01] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Monta o carrinho na LOJA (preço resolvido no backend).
  v_cart := public.b2b_cart_add_item(v_um, v_prod, 2);
  IF v_prod2 IS NOT NULL THEN
    PERFORM public.b2b_cart_add_item(v_um, v_prod2, 3);
  END IF;

  SELECT unit_price INTO v_preco_carrinho
    FROM public.b2b_cart_get(v_um)
   WHERE product_id = v_prod;

  IF v_preco_carrinho IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o carrinho não expôs o preço unitário no backend.';
    RETURN;
  END IF;

  v_pedidos := pg_temp.b2b6_count_quotes(v_um, v_user);

  -- (b) Finaliza.
  SELECT o.quote_id, o.number, o.total, o.item_count
    INTO v_quote, v_number, v_total, v_count
    FROM public.b2b_create_order(v_um, 'pedido de teste E6') o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — b2b_create_order não devolveu o pedido.';
    RETURN;
  END IF;

  -- (c) O pedido nasce no banco com origem, status, número, data/hora,
  --     lojista e condições comerciais confirmadas.
  v_head := pg_temp.b2b6_quote(v_quote);
  IF v_head->>'origin' IS DISTINCT FROM 'B2B' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o pedido não nasceu com origin=B2B.';
    RETURN;
  END IF;
  IF v_head->>'status' IS DISTINCT FROM 'SENT' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o pedido não nasceu com status SENT (recebido pela distribuidora).';
    RETURN;
  END IF;
  IF v_head->>'buyer_customer_profile_id' IS DISTINCT FROM pg_temp.b2b6_profile(v_user)::text THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o pedido não ficou vinculado ao lojista.';
    RETURN;
  END IF;
  IF (v_head->>'number')::integer IS DISTINCT FROM v_number OR v_number IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o número do pedido não foi gerado.';
    RETURN;
  END IF;
  IF (v_head->>'b2b_confirmed_at')::timestamptz IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — a data/hora da confirmação não foi registrada.';
    RETURN;
  END IF;
  IF v_head->'commercial_terms' IS NULL OR jsonb_typeof(v_head->'commercial_terms') <> 'object' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — as condições comerciais confirmadas não foram registradas.';
    RETURN;
  END IF;

  -- (d) Itens com o snapshot completo.
  v_itens := pg_temp.b2b6_quote_items(v_quote);
  IF jsonb_array_length(v_itens) <> v_count OR v_count < 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — a quantidade de itens gravados (%) não confere com o devolvido (%).',
      jsonb_array_length(v_itens), v_count;
    RETURN;
  END IF;

  v_soma := 0;
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_itens) LOOP
    IF (v_item->>'product_id')::uuid IS NULL
       OR (v_item->>'product_name') IS NULL
       OR (v_item->>'quantity')::numeric IS NULL
       OR (v_item->>'price')::numeric IS NULL THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T01] FAIL — item sem o snapshot obrigatório (produto/descrição/qtd/preço).';
      RETURN;
    END IF;
    IF round((v_item->>'price')::numeric * (v_item->>'quantity')::numeric, 2)
       IS DISTINCT FROM round((v_item->>'subtotal')::numeric, 2) THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T01] FAIL — o subtotal do item não confere com preço x quantidade.';
      RETURN;
    END IF;
    v_soma := v_soma + round((v_item->>'subtotal')::numeric, 2);
  END LOOP;

  IF round(v_soma, 2) IS DISTINCT FROM round(v_total, 2)
     OR round((v_head->>'total')::numeric, 2) IS DISTINCT FROM round(v_total, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o total do pedido (%) não confere com a soma dos itens (%).',
      v_total, v_soma;
    RETURN;
  END IF;

  -- (e) O preço confirmado é o preço resolvido no backend (o mesmo exibido
  --     no carrinho) e o preço de catálogo fica congelado em `base_price`;
  --     o SKU e a descrição também ficam congelados.
  SELECT (e->>'price')::numeric INTO v_preco_item
    FROM jsonb_array_elements(v_itens) e
   WHERE (e->>'product_id')::uuid = v_prod;

  IF v_preco_item IS NULL OR round(v_preco_carrinho, 2) IS DISTINCT FROM round(v_preco_item, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o preço cobrado no item (%), difere do preço resolvido no backend (%).',
      v_preco_item, v_preco_carrinho;
    RETURN;
  END IF;

  v_base := pg_temp.b2b6_product_price(v_prod);
  IF v_base IS NOT NULL AND round(v_base, 2) IS DISTINCT FROM round(
       (SELECT (e->>'base_price')::numeric FROM jsonb_array_elements(v_itens) e
         WHERE (e->>'product_id')::uuid = v_prod), 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o preço de catálogo não foi congelado no item.';
    RETURN;
  END IF;

  v_sku := pg_temp.b2b6_product_sku(v_prod);
  IF (SELECT (e->>'product_sku') FROM jsonb_array_elements(v_itens) e
       WHERE (e->>'product_id')::uuid = v_prod) IS DISTINCT FROM v_sku THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o SKU não foi congelado no item.';
    RETURN;
  END IF;

  -- (f) O carrinho foi CONVERTIDO e um novo carrinho vazio foi aberto.
  IF pg_temp.b2b6_cart_status(v_cart) IS DISTINCT FROM 'converted' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o carrinho não foi convertido.';
    RETURN;
  END IF;
  IF jsonb_array_length(pg_temp.b2b6_cart_items(v_um, v_user)) <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o novo carrinho não está vazio.';
    RETURN;
  END IF;
  IF pg_temp.b2b6_count_quotes(v_um, v_user) <> v_pedidos + 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — exatamente um pedido deveria ter sido criado.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T01] PASS — finalização transacional: pedido % criado com % item(ns), total %, número e data/hora registrados, carrinho convertido.',
    v_number, v_count, v_total;
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — Duplicidade de finalização bloqueada (idempotência)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user       uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um         uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod       uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_quote1     uuid;
  v_quote2     uuid;
  v_number1    integer;
  v_number2    integer;
  v_total1     numeric;
  v_total2     numeric;
  v_count1     integer;
  v_count2     integer;
  v_pedidos    integer;
  v_conversoes integer;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T02] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_pedidos    := pg_temp.b2b6_count_quotes(v_um, v_user);
  v_conversoes := pg_temp.b2b6_count_conversions(v_um, v_user);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);

  SELECT o.quote_id, o.number, o.total, o.item_count
    INTO v_quote1, v_number1, v_total1, v_count1
    FROM public.b2b_create_order(v_um, NULL) o;

  -- Segunda finalização (o carrinho já foi convertido): NÃO pode duplicar.
  SELECT o.quote_id, o.number, o.total, o.item_count
    INTO v_quote2, v_number2, v_total2, v_count2
    FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote1 IS NULL OR v_quote2 IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a finalização não devolveu o pedido.';
    RETURN;
  END IF;

  IF v_quote2 IS DISTINCT FROM v_quote1
     OR v_number2 IS DISTINCT FROM v_number1
     OR v_total2 IS DISTINCT FROM v_total1
     OR v_count2 IS DISTINCT FROM v_count1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a segunda finalização não devolveu o MESMO pedido.';
    RETURN;
  END IF;

  IF pg_temp.b2b6_count_quotes(v_um, v_user) <> v_pedidos + 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a finalização duplicou o pedido.';
    RETURN;
  END IF;

  IF pg_temp.b2b6_count_conversions(v_um, v_user) <> v_conversoes + 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a conversão do carrinho foi duplicada.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T02] PASS — duplicidade bloqueada: a 2ª finalização devolveu o mesmo pedido % (1 pedido, 1 conversão).',
    v_number1;
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Histórico imutável: item e pedido não podem ser alterados/excluídos
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_membro  uuid := nullif(current_setting('b2b.membro_um', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_quote   uuid;
  v_item    uuid;
  v_preco   numeric;
  v_qtd     numeric;
  v_preco_antes numeric;
  v_qtd_antes   numeric;
  v_rows    integer;
  v_negado  boolean;
  v_erro    text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM set_config('b2b.t03.estado', 'skip', true);
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM set_config('b2b.t03.estado', 'fail', true);
    RAISE NOTICE '[b2b][T03] FAIL — não foi possível montar o pedido de teste.';
    RETURN;
  END IF;

  SELECT (e->>'id')::uuid, (e->>'price')::numeric, (e->>'quantity')::numeric
    INTO v_item, v_preco_antes, v_qtd_antes
    FROM jsonb_array_elements(pg_temp.b2b6_quote_items(v_quote)) e
   LIMIT 1;

  IF v_item IS NULL THEN
    PERFORM set_config('b2b.t03.estado', 'fail', true);
    RAISE NOTICE '[b2b][T03] FAIL — o pedido de teste não tem itens.';
    RETURN;
  END IF;

  v_preco := v_preco_antes;
  v_qtd   := v_qtd_antes;

  -- (a) O LOJISTA não altera o preço do item: a RLS filtra a linha
  --     (0 linhas afetadas — a RLS não levanta erro). Se alguma política
  --     deixar passar, o trigger de imutabilidade recusa (erro).
  v_negado := false;
  v_rows := 0;
  BEGIN
    UPDATE public.quote_items qi SET price = price + 1 WHERE qi.id = v_item;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;
  IF NOT (v_negado OR v_rows = 0) THEN
    PERFORM set_config('b2b.t03.estado', 'fail', true);
    RAISE NOTICE '[b2b][T03] FAIL — o lojista alterou o preço de um item confirmado (% linha(s)).', v_rows;
    RETURN;
  END IF;

  -- (b) O LOJISTA não altera o total do pedido.
  v_negado := false;
  v_rows := 0;
  BEGIN
    UPDATE public.quotes q SET total = total + 100 WHERE q.id = v_quote;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;
  IF NOT (v_negado OR v_rows = 0) THEN
    PERFORM set_config('b2b.t03.estado', 'fail', true);
    RAISE NOTICE '[b2b][T03] FAIL — o lojista alterou o total de um pedido confirmado (% linha(s)).', v_rows;
    RETURN;
  END IF;

  -- (c) O MEMBRO DA DISTRIBUIDORA também não altera a quantidade: ou a RLS
  --     filtra (0 linhas) ou o trigger de imutabilidade recusa (erro).
  IF v_membro IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);

    v_negado := false;
    v_rows := 0;
    BEGIN
      UPDATE public.quote_items qi SET quantity = 99 WHERE qi.id = v_item;
      GET DIAGNOSTICS v_rows = ROW_COUNT;
    EXCEPTION WHEN OTHERS THEN
      v_negado := true;
      v_erro := SQLERRM;
    END;

    IF NOT (v_negado OR v_rows = 0) THEN
      PERFORM set_config('b2b.t03.estado', 'fail', true);
      RAISE NOTICE '[b2b][T03] FAIL — o membro da distribuidora alterou a quantidade de um item confirmado.';
      RETURN;
    END IF;
  END IF;

  -- (d) O snapshot continua intacto (leitura pelo ajudante, sem depender da
  --     política de SELECT do ator).
  SELECT (e->>'price')::numeric, (e->>'quantity')::numeric
    INTO v_preco, v_qtd
    FROM jsonb_array_elements(pg_temp.b2b6_quote_items(v_quote)) e
   WHERE (e->>'id')::uuid = v_item;

  IF v_preco IS DISTINCT FROM v_preco_antes
     OR v_qtd IS DISTINCT FROM v_qtd_antes THEN
    PERFORM set_config('b2b.t03.estado', 'fail', true);
    RAISE NOTICE '[b2b][T03] FAIL — o item confirmado não está mais com os valores originais.';
    RETURN;
  END IF;

  PERFORM set_config('b2b.t03.estado', 'pass', true);
  RAISE NOTICE '[b2b][T03] PASS (parte 1) — o lojista e o membro da distribuidora não alteraram itens/valores confirmados (RLS + trigger).';
END $t$;

-- (e) NEM O DONO DO BANCO reescreve ou exclui o histórico: a proteção está no
--     DADO, não na interface. Aqui o papel volta ao dono (RLS desligada).
RESET ROLE;
DO $t2$
DECLARE
  v_quote  uuid;
  v_item   uuid;
  v_estado text;
  v_final  text := 'pass';
  v_msg    text := '';
  v_negado boolean;
  v_erro   text;
BEGIN
  -- Este teste tem duas metades (papel do lojista e papel do dono do banco):
  -- a contagem acontece UMA única vez, aqui no final.
  v_estado := COALESCE(current_setting('b2b.t03.estado', true), 'fail');

  IF v_estado = 'skip' THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  SELECT q.id INTO v_quote
    FROM public.quotes q
   WHERE q.origin = 'B2B'
     AND q.buyer_customer_profile_id = pg_temp.b2b6_profile(
           nullif(current_setting('b2b.user_a', true), '')::uuid)
   ORDER BY q.created_at DESC, q.id DESC
   LIMIT 1;

  IF v_quote IS NULL THEN
    v_final := 'fail';
    v_msg   := 'pedido de teste não encontrado';
  ELSE
    SELECT (e->>'id')::uuid INTO v_item
      FROM jsonb_array_elements(pg_temp.b2b6_quote_items(v_quote)) e
     LIMIT 1;

    -- (e.1) Alterar o preço do item.
    v_negado := false;
    BEGIN
      UPDATE public.quote_items qi SET price = price + 1 WHERE qi.id = v_item;
    EXCEPTION WHEN OTHERS THEN
      v_negado := true;
      v_erro := SQLERRM;
    END;
    IF NOT v_negado THEN
      v_final := 'fail';
      v_msg   := 'o preço do item confirmado foi alterado';
    END IF;

    -- (e.2) Excluir o item.
    IF v_final = 'pass' THEN
      v_negado := false;
      BEGIN
        DELETE FROM public.quote_items qi WHERE qi.id = v_item;
      EXCEPTION WHEN OTHERS THEN
        v_negado := true;
        v_erro := SQLERRM;
      END;
      IF NOT v_negado THEN
        v_final := 'fail';
        v_msg   := 'o item do pedido confirmado foi excluído';
      END IF;
    END IF;

    -- (e.3) Excluir o pedido.
    IF v_final = 'pass' THEN
      v_negado := false;
      BEGIN
        DELETE FROM public.quotes q WHERE q.id = v_quote;
      EXCEPTION WHEN OTHERS THEN
        v_negado := true;
        v_erro := SQLERRM;
      END;
      IF NOT v_negado THEN
        v_final := 'fail';
        v_msg   := 'o pedido confirmado foi excluído';
      END IF;
    END IF;
  END IF;

  -- Se a metade com o lojista já falhou, o teste inteiro falhou.
  IF v_estado = 'fail' THEN
    v_final := 'fail';
    IF v_msg = '' THEN
      v_msg := 'a verificação de RLS/imutabilidade pelo lojista falhou';
    END IF;
  END IF;

  IF v_final = 'pass' THEN
    PERFORM nextval('pg_temp.b2b_passed');
    RAISE NOTICE '[b2b][T03] PASS — lojista, membro da distribuidora e dono do banco não alteraram nem excluíram itens/pedidos confirmados (erro: %).',
      COALESCE(v_erro, '(não houve erro)');
  ELSE
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — %.', v_msg;
  END IF;
END $t2$;
ROLLBACK;

-- =============================================================================
-- T04 — Alteração posterior no cadastro do produto não altera o pedido anterior
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_quote  uuid;
  v_total  numeric;
  v_nome   text;
  v_preco  numeric;
  v_sku    text;
  v_qtd    numeric;
  v_nome_antes   text;
  v_sku_antes    text;
  v_preco_antes  numeric;
  v_qtd_antes    numeric;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T04] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 4);
  SELECT o.quote_id, o.total INTO v_quote, v_total FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  -- Snapshot do pedido imediatamente após a compra.
  SELECT (e->>'name')::text, (e->>'sku')::text, (e->>'price')::numeric, (e->>'quantity')::numeric
    INTO v_nome_antes, v_sku_antes, v_preco_antes, v_qtd_antes
    FROM jsonb_array_elements(pg_temp.b2b6_quote_items(v_quote)) e
   WHERE (e->>'product_id')::uuid = v_prod;

  IF v_nome_antes IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o pedido de teste não contém o produto comprado.';
    RETURN;
  END IF;

  -- A distribuidora altera o CADASTRO do produto depois da venda.
  PERFORM pg_temp.b2b6_change_product(v_prod);

  -- O pedido anterior continua com o snapshot original.
  SELECT (e->>'name')::text, (e->>'sku')::text, (e->>'price')::numeric, (e->>'quantity')::numeric
    INTO v_nome, v_sku, v_preco, v_qtd
    FROM jsonb_array_elements(pg_temp.b2b6_quote_items(v_quote)) e
   WHERE (e->>'product_id')::uuid = v_prod;

  IF v_nome IS DISTINCT FROM v_nome_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o nome do produto no pedido mudou com o cadastro.';
    RETURN;
  END IF;

  IF v_sku IS DISTINCT FROM v_sku_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o SKU do item mudou com o cadastro do produto.';
    RETURN;
  END IF;

  IF v_preco IS DISTINCT FROM v_preco_antes
     OR v_qtd IS DISTINCT FROM v_qtd_antes THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o preço/quantidade do item mudou com o cadastro do produto.';
    RETURN;
  END IF;

  IF round(v_preco * v_qtd, 2) IS DISTINCT FROM round(v_total, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o total do pedido não confere com o snapshot do item.';
    RETURN;
  END IF;

  IF (pg_temp.b2b6_quote(v_quote)->>'total')::numeric IS DISTINCT FROM round(v_total, 2) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o total do pedido mudou com o cadastro do produto.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T04] PASS — cadastro do produto alterado depois; o pedido anterior manteve nome, SKU, preço, quantidade e total (%).',
    v_total;
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — Valores/condições comerciais confirmados são imutáveis
--       (roda como o DONO da tabela: a RLS é desligada de propósito para
--        provar que quem recusa é o trigger de imutabilidade, não a interface)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_total  numeric;
  v_negado boolean;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T05] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  -- O lojista finaliza o pedido (papel de lojista).
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id, o.total INTO v_quote, v_total FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  -- (a) Total confirmado.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET total = total + 100 WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o total confirmado foi alterado.';
    RETURN;
  END IF;
  IF v_erro NOT LIKE '%imutavel%' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o bloqueio do total veio de outra causa (erro: %).', v_erro;
    RETURN;
  END IF;

  -- (b) Desconto confirmado.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET discount = discount + 50 WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o desconto confirmado foi alterado.';
    RETURN;
  END IF;

  -- (c) Condições comerciais confirmadas.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET commercial_terms = '{"currency":"USD"}'::jsonb WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — as condições comerciais confirmadas foram alteradas.';
    RETURN;
  END IF;

  -- (d) Número do pedido.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET number = number + 1000 WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o número do pedido foi alterado.';
    RETURN;
  END IF;

  -- (e) Lixeira (soft delete) bloqueada para pedido confirmado.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET deleted_at = now() WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o pedido confirmado foi mandado para a lixeira.';
    RETURN;
  END IF;

  -- (f) Status fora do fluxo B2B.
  v_negado := false;
  BEGIN
    UPDATE public.quotes q SET status = 'DRAFT' WHERE q.id = v_quote;
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o pedido confirmado saiu do fluxo de status B2B.';
    RETURN;
  END IF;
  IF v_erro NOT LIKE '%fluxo de status%' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o bloqueio do status veio de outra causa (erro: %).', v_erro;
    RETURN;
  END IF;

  -- (g) Nada mudou no fim das tentativas.
  IF (pg_temp.b2b6_quote(v_quote)->>'total')::numeric IS DISTINCT FROM round(v_total, 2)
     OR (pg_temp.b2b6_quote(v_quote)->>'status') IS DISTINCT FROM 'SENT'
     OR (pg_temp.b2b6_quote(v_quote)->>'deleted_at') IS NOT NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o pedido confirmado ficou com valores alterados.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T05] PASS — total, desconto, condições comerciais, número, lixeira e status fora do fluxo bloqueados.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T06 — Pedido B2B só nasce pela finalização; item não pode ser acrescentado
-- =============================================================================
BEGIN;
-- Garante que a transação NÃO está marcada como "finalizando".
SELECT set_config('b2b.finalizing', 'off', true);
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_prod2  uuid := nullif(current_setting('b2b.product_um2', true), '')::uuid;
  v_quote  uuid;
  v_negado boolean;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T06] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) INSERT direto de pedido B2B (fora da finalização) é bloqueado.
  v_negado := false;
  BEGIN
    INSERT INTO public.quotes (
      company_id, customer_name, number, status, origin, total,
      discount, installments, interval_days
    )
    VALUES (v_um, 'pedido avulso', 999999, 'SENT', 'B2B', 10, 0, 1, 30);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — um pedido B2B foi criado fora da finalização.';
    RETURN;
  END IF;

  IF v_erro NOT LIKE '%finaliza%' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — o bloqueio veio de outra causa (erro: %).', v_erro;
    RETURN;
  END IF;

  -- (b) Item não pode ser acrescentado a um pedido confirmado fora da
  --     finalização (a GUC é interna da transação de finalização).
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  PERFORM set_config('b2b.finalizing', 'off', true);

  v_negado := false;
  BEGIN
    INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price)
    VALUES (v_quote, COALESCE(v_prod2, v_prod), 'item avulso', 'SKU-AVULSO', 1, 1);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — foi possível acrescentar item a um pedido confirmado.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T06] PASS — pedido B2B só nasce pela finalização do carrinho e item não pode ser acrescentado depois (erro: %).',
    COALESCE(v_erro, '(não houve erro)');
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — Fluxo de status completo + registro do responsável
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_membro  uuid := nullif(current_setting('b2b.membro_um', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_quote   uuid;
  v_status  text;
  v_novo    text;
  v_hist    jsonb;
  v_entradas integer;
  v_erro    text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL OR v_membro IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T07] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto / membro com create_orders).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  -- A partir de agora fala a distribuidora.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);

  FOREACH v_status IN ARRAY ARRAY[
    'RECEIVED', 'IN_ANALYSIS', 'APPROVED', 'SEPARATION',
    'INVOICED', 'OUT_FOR_DELIVERY', 'COMPLETED'
  ] LOOP
    v_novo := NULL;
    v_erro := NULL;
    BEGIN
      SELECT s.status INTO v_novo
        FROM public.b2b_set_order_status(v_quote, v_status, 'avanço do teste E6') s;
    EXCEPTION WHEN OTHERS THEN
      v_erro := SQLERRM;
    END;

    IF v_novo IS DISTINCT FROM v_status THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T07] FAIL — a transição para % não foi aplicada (erro: %).',
        v_status, COALESCE(v_erro, '(sem erro)');
      RETURN;
    END IF;
  END LOOP;

  IF (pg_temp.b2b6_quote(v_quote)->>'status') IS DISTINCT FROM 'COMPLETED' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o pedido não chegou ao status CONCLUÍDO.';
    RETURN;
  END IF;

  -- Histórico: criação + 7 transições, todas com o responsável.
  v_hist := pg_temp.b2b6_history(v_quote);
  v_entradas := jsonb_array_length(v_hist);
  IF v_entradas <> 8 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o histórico tem % registro(s) (esperado 8: criação + 7 transições).', v_entradas;
    RETURN;
  END IF;

  IF (v_hist->0->>'to') IS DISTINCT FROM 'SENT' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o histórico não registra a criação do pedido.';
    RETURN;
  END IF;

  IF (v_hist->0->>'by') IS DISTINCT FROM v_user::text THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a criação do pedido não registrou o lojista como responsável.';
    RETURN;
  END IF;

  IF (v_hist->7->>'to') IS DISTINCT FROM 'COMPLETED'
     OR (v_hist->7->>'by') IS DISTINCT FROM v_membro::text THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a última transição não registrou o responsável da distribuidora.';
    RETURN;
  END IF;

  IF (v_hist->3->>'from') IS DISTINCT FROM 'IN_ANALYSIS'
     OR (v_hist->3->>'to') IS DISTINCT FROM 'APPROVED' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a sequência de status registrada não confere com o fluxo.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T07] PASS — fluxo de status completo (8 estados) registrado com o responsável em % linha(s) de histórico.',
    v_entradas;
END $t$;
ROLLBACK;

-- =============================================================================
-- T08 — Permissão `create_orders` exigida e transições inválidas recusadas
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_membro uuid := nullif(current_setting('b2b.membro_sem_um', true), '')::uuid;
  v_quote  uuid;
  v_negado boolean;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T08] SKIP — faltam fixtures (lojista A / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  -- Membro SEM a permissão `create_orders` (vendedor comum).
  IF v_membro IS NULL THEN
    v_membro := nullif(current_setting('b2b.user_b', true), '')::uuid;
    IF v_membro IS NULL THEN
      PERFORM nextval('pg_temp.b2b_skipped');
      RAISE NOTICE '[b2b][T08] SKIP — não há segundo usuário para simular o membro sem permissão.';
      RETURN;
    END IF;
    PERFORM pg_temp.b2b6_member_without_permission(v_um, v_membro);
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);

  -- (a) Sem permissão: não altera o status.
  v_negado := false;
  BEGIN
    PERFORM public.b2b_set_order_status(v_quote, 'RECEIVED', 'sem permissão');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — um membro sem `create_orders` alterou o status do pedido.';
    RETURN;
  END IF;

  IF (pg_temp.b2b6_quote(v_quote)->>'status') IS DISTINCT FROM 'SENT' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o status do pedido mudou sem a permissão `create_orders`.';
    RETURN;
  END IF;

  -- (b) Com a permissão explícita: altera o status.
  PERFORM pg_temp.b2b6_grant_create_orders(v_um, v_membro);

  v_negado := false;
  BEGIN
    PERFORM public.b2b_set_order_status(v_quote, 'RECEIVED', 'com permissão');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o membro COM `create_orders` não conseguiu alterar o status (erro: %).', v_erro;
    RETURN;
  END IF;

  IF (pg_temp.b2b6_quote(v_quote)->>'status') IS DISTINCT FROM 'RECEIVED' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o status não avançou para RECEIVED.';
    RETURN;
  END IF;

  -- (c) Transição inválida (RECEIVED -> APPROVED) é recusada.
  v_negado := false;
  BEGIN
    PERFORM public.b2b_set_order_status(v_quote, 'APPROVED', 'salto indevido');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — uma transição inválida de status foi aceita.';
    RETURN;
  END IF;

  -- (d) Cancelamento a partir de um estado aberto: permitido.
  v_negado := false;
  BEGIN
    PERFORM public.b2b_set_order_status(v_quote, 'CANCELED', 'cancelamento');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o cancelamento do pedido aberto foi recusado (erro: %).', v_erro;
    RETURN;
  END IF;

  IF (pg_temp.b2b6_quote(v_quote)->>'status') IS DISTINCT FROM 'CANCELED' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o cancelamento não foi registrado.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T08] PASS — permissão `create_orders` exigida (sem ela o status não muda), transição inválida recusada e cancelamento aceito.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T09 — O lojista não consulta pedidos de outro lojista
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_userb  uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_prod   uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_quote  uuid;
  v_n      integer;
  v_negado boolean;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_userb IS NULL OR v_um IS NULL OR v_prod IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T09] SKIP — faltam fixtures (dois lojistas / Distribuidora Um / produto).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote FROM public.b2b_create_order(v_um, NULL) o;

  IF v_quote IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — não foi possível criar o pedido de teste.';
    RETURN;
  END IF;

  -- (a) O próprio lojista enxerga o seu pedido.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o lojista não enxergou o próprio pedido (% linha(s)).', v_n;
    RETURN;
  END IF;

  -- (b) Outro lojista não enxerga nada pelo portal.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_userb, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o lojista B enxergou % pedido(s) que não são dele.', v_n;
    RETURN;
  END IF;

  -- (c) O detalhe do pedido alheio é recusado.
  v_negado := false;
  BEGIN
    PERFORM public.b2b_my_order_detail(v_quote);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o lojista B abriu o detalhe do pedido do lojista A.';
    RETURN;
  END IF;

  -- (d) Pela RLS, o lojista B não lê nenhum pedido diretamente.
  SELECT count(*) INTO v_n FROM public.quotes;
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — a RLS devolveu % pedido(s) ao lojista B.', v_n;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T09] PASS — o lojista só enxerga os próprios pedidos (portal, detalhe e RLS).';
END $t$;
ROLLBACK;

-- =============================================================================
-- T10 — A distribuidora só consulta os pedidos da PRÓPRIA empresa
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'approved');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user       uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_membro     uuid := nullif(current_setting('b2b.membro_um', true), '')::uuid;
  v_um         uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois       uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod       uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prodd      uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_quote_um   uuid;
  v_quote_dois uuid;
  v_n      integer;
  v_negado boolean;
  v_erro   text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_prod IS NULL OR v_prodd IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T10] SKIP — faltam fixtures (lojista A / duas distribuidoras / produtos).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  SELECT o.quote_id INTO v_quote_um FROM public.b2b_create_order(v_um, NULL) o;
  PERFORM public.b2b_cart_add_item(v_dois, v_prodd, 3);
  SELECT o.quote_id INTO v_quote_dois FROM public.b2b_create_order(v_dois, NULL) o;

  IF v_quote_um IS NULL OR v_quote_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — não foi possível criar os pedidos de teste.';
    RETURN;
  END IF;

  -- A partir de agora fala o MEMBRO da Distribuidora Um.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);

  -- (a) Não vê os pedidos da concorrente (RLS).
  SELECT count(*) INTO v_n FROM public.quotes q WHERE q.company_id = v_dois;
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o membro da Um enxergou % pedido(s) da Dois.', v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.quote_items qi
    JOIN public.quotes q ON q.id = qi.quote_id
   WHERE q.company_id = v_dois;
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o membro da Um enxergou % item(ns) de pedido da Dois.', v_n;
    RETURN;
  END IF;

  -- (b) Não altera o pedido da concorrente.
  v_negado := false;
  BEGIN
    PERFORM public.b2b_set_order_status(v_quote_dois, 'RECEIVED', 'invasão');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true; v_erro := SQLERRM;
  END;
  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o membro da Um alterou o status de um pedido da Dois.';
    RETURN;
  END IF;

  -- (c) Enxerga os próprios pedidos da empresa.
  SELECT count(*) INTO v_n FROM public.quotes q WHERE q.company_id = v_um AND q.id = v_quote_um;
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o membro da Um não enxergou o próprio pedido.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_n FROM public.quote_items qi WHERE qi.quote_id = v_quote_um;
  IF v_n < 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o membro da Um não enxergou os itens do próprio pedido.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T10] PASS — a distribuidora consultou apenas os próprios pedidos, clientes e valores (pedido alheio bloqueado).';
END $t$;
ROLLBACK;

-- =============================================================================
-- T11 — Portal do lojista: filtros, paginação, distribuidoras e detalhe
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_membro  uuid := nullif(current_setting('b2b.membro_um', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prod2   uuid := nullif(current_setting('b2b.product_um2', true), '')::uuid;
  v_prodd   uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_quote1  uuid;
  v_quote2  uuid;
  v_quote3  uuid;
  v_num1    integer;
  v_n       integer;
  v_id_a    uuid;
  v_id_b    uuid;
  v_detalhe jsonb;
  v_dist    integer;
  v_erro    text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_prod IS NULL OR v_prodd IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T11] SKIP — faltam fixtures (lojista A / duas distribuidoras / produtos).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (1) Dois pedidos na Distribuidora Um e um na Dois.
  PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
  IF v_prod2 IS NOT NULL THEN
    PERFORM public.b2b_cart_add_item(v_um, v_prod2, 3);
  END IF;
  SELECT o.quote_id, o.number INTO v_quote1, v_num1 FROM public.b2b_create_order(v_um, NULL) o;

  PERFORM public.b2b_cart_add_item(v_um, v_prod, 1);
  SELECT o.quote_id INTO v_quote2 FROM public.b2b_create_order(v_um, NULL) o;

  PERFORM public.b2b_cart_add_item(v_dois, v_prodd, 2);
  SELECT o.quote_id INTO v_quote3 FROM public.b2b_create_order(v_dois, NULL) o;

  IF v_quote1 IS NULL OR v_quote2 IS NULL OR v_quote3 IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — não foi possível criar os pedidos de teste.';
    RETURN;
  END IF;

  -- (2) Filtro por DISTRIBUIDORA.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 3 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o portal listou % pedido(s) (esperado 3).', v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(v_um, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por distribuidora Um devolveu % linha(s) (esperado 2).', v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(v_dois, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por distribuidora Dois devolveu % linha(s) (esperado 1).', v_n;
    RETURN;
  END IF;

  -- (3) Filtro por STATUS.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, 'SENT', NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 3 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por status SENT devolveu % linha(s) (esperado 3).', v_n;
    RETURN;
  END IF;

  -- Um pedido avança para RECEBIDO (fala a distribuidora).
  IF v_membro IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_membro, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.b2b_set_order_status(v_quote2, 'RECEIVED', 'teste');
    EXCEPTION WHEN OTHERS THEN
      v_erro := SQLERRM;
    END;
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  END IF;

  IF (pg_temp.b2b6_quote(v_quote2)->>'status') IS DISTINCT FROM 'RECEIVED' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o pedido não avançou para RECEIVED (erro: %).', COALESCE(v_erro, '(sem erro)');
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, 'RECEIVED', NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por status RECEIVED devolveu % linha(s) (esperado 1).', v_n;
    RETURN;
  END IF;

  -- (4) Filtro por PERÍODO.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, (CURRENT_DATE + 1), NULL::date, NULL::text, 50, 0);
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por período futuro devolveu % linha(s) (esperado 0).', v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, (CURRENT_DATE - 1), NULL::date, NULL::text, 50, 0);
  IF v_n <> 3 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o filtro por período passado devolveu % linha(s) (esperado 3).', v_n;
    RETURN;
  END IF;

  -- (5) PESQUISA pelo número do pedido.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, v_num1::text, 50, 0);
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a pesquisa pelo número % devolveu % linha(s) (esperado 1).', v_num1, v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, '999999', 50, 0);
  IF v_n <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a pesquisa por número inexistente devolveu % linha(s) (esperado 0).', v_n;
    RETURN;
  END IF;

  -- (6) PAGINAÇÃO no banco.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 1, 0);
  IF v_n <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a página 1 devolveu % linha(s) (esperado 1).', v_n;
    RETURN;
  END IF;

  SELECT o.id INTO v_id_a
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 1, 0) o;
  SELECT o.id INTO v_id_b
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 1, 1) o;
  IF v_id_a IS NULL OR v_id_b IS NULL OR v_id_a = v_id_b THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — a paginação não avançou entre as páginas.';
    RETURN;
  END IF;

  -- (7) DISTRIBUIDORAS com pedidos (filtro do portal).
  SELECT count(*) INTO v_dist FROM public.b2b_my_distributors();
  IF v_dist <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o portal listou % distribuidora(s) (esperado 2).', v_dist;
    RETURN;
  END IF;

  -- (8) DETALHE do pedido: itens, valores, condições e histórico.
  v_detalhe := public.b2b_my_order_detail(v_quote1);
  IF v_detalhe IS NULL OR jsonb_typeof(v_detalhe->'items') <> 'array'
     OR jsonb_array_length(v_detalhe->'items') < 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o detalhe do pedido não trouxe os itens.';
    RETURN;
  END IF;
  IF v_detalhe->'commercial_terms' IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o detalhe do pedido não trouxe as condições comerciais.';
    RETURN;
  END IF;
  IF jsonb_array_length(v_detalhe->'history') < 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o detalhe do pedido não trouxe o histórico.';
    RETURN;
  END IF;
  IF (v_detalhe->>'number')::integer IS DISTINCT FROM v_num1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o detalhe do pedido não confere com o número esperado.';
    RETURN;
  END IF;
  IF (v_detalhe->>'distributor_name') IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — o detalhe do pedido não trouxe o nome da distribuidora.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T11] PASS — portal do lojista: filtros por distribuidora, status, período e número, paginação no banco, lista de distribuidoras e detalhe com itens/condições/histórico.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T12 — Mesmo lojista em DUAS distribuidoras diferentes
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b6_prepare(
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
  v_prod    uuid := nullif(current_setting('b2b.product_um', true), '')::uuid;
  v_prodd   uuid := nullif(current_setting('b2b.product_dois', true), '')::uuid;
  v_quote_um   uuid;
  v_quote_dois uuid;
  v_num_um     integer;
  v_num_dois   integer;
  v_total_um   numeric;
  v_total_dois numeric;
  v_itens_um   jsonb;
  v_itens_dois jsonb;
  v_n          integer;
  v_dist       integer;
  v_erro       text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_prod IS NULL OR v_prodd IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T12] SKIP — faltam fixtures (lojista A / duas distribuidoras / produtos).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- Compra na Distribuidora Um.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_um, v_prod, 2);
    SELECT o.quote_id, o.number, o.total
      INTO v_quote_um, v_num_um, v_total_um
      FROM public.b2b_create_order(v_um, NULL) o;
  EXCEPTION WHEN OTHERS THEN
    v_erro := SQLERRM;
  END;

  -- Compra na Distribuidora Dois.
  BEGIN
    PERFORM public.b2b_cart_add_item(v_dois, v_prodd, 3);
    SELECT o.quote_id, o.number, o.total
      INTO v_quote_dois, v_num_dois, v_total_dois
      FROM public.b2b_create_order(v_dois, NULL) o;
  EXCEPTION WHEN OTHERS THEN
    v_erro := COALESCE(v_erro, '') || ' | ' || SQLERRM;
  END;

  IF v_quote_um IS NULL OR v_quote_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — não foi possível criar os pedidos nas duas distribuidoras (erro: %).',
      COALESCE(v_erro, '(sem erro)');
    RETURN;
  END IF;

  -- (a) Um pedido em cada distribuidora, com a distribuidora correta.
  IF (pg_temp.b2b6_quote(v_quote_um)->>'company_id') IS DISTINCT FROM v_um::text
     OR (pg_temp.b2b6_quote(v_quote_dois)->>'company_id') IS DISTINCT FROM v_dois::text THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — os pedidos não ficaram vinculados às distribuidoras corretas.';
    RETURN;
  END IF;

  -- (b) Os itens NÃO se misturam entre as distribuidoras.
  v_itens_um   := pg_temp.b2b6_quote_items(v_quote_um);
  v_itens_dois := pg_temp.b2b6_quote_items(v_quote_dois);

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens_um) e
              WHERE (e->>'product_id')::uuid <> v_prod) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o pedido da Um contém produto de outra distribuidora.';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens_dois) e
              WHERE (e->>'product_id')::uuid <> v_prodd) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o pedido da Dois contém produto de outra distribuidora.';
    RETURN;
  END IF;

  -- (c) O lojista vê os DOIS pedidos em UMA única tela.
  SELECT count(*) INTO v_n
    FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0);
  IF v_n <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o portal listou % pedido(s) (esperado 2, um por distribuidora).', v_n;
    RETURN;
  END IF;

  SELECT count(*) INTO v_dist FROM public.b2b_my_distributors();
  IF v_dist <> 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o portal listou % distribuidora(s) (esperado 2).', v_dist;
    RETURN;
  END IF;

  -- (d) Cada linha traz a distribuidora e o total do SEU pedido.
  IF EXISTS (
    SELECT 1 FROM public.b2b_my_orders(NULL::uuid, NULL::text, NULL::date, NULL::date, NULL::text, 50, 0) o
     WHERE (o.company_id = v_um AND o.total IS DISTINCT FROM round(v_total_um, 2))
        OR (o.company_id = v_dois AND o.total IS DISTINCT FROM round(v_total_dois, 2))
        OR o.distributor_name IS NULL
        OR o.distributor_slug IS NULL
  ) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — a lista do portal não trouxe distribuidora/total corretos.';
    RETURN;
  END IF;

  -- (e) Os pedidos têm número próprio de cada distribuidora.
  IF v_num_um IS NULL OR v_num_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — os pedidos não receberam número.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T12] PASS — mesmo lojista em duas distribuidoras: pedidos % (Um) e % (Dois) vistos na mesma tela, com dados e itens separados.',
    v_num_um, v_num_dois;
END $t$;
ROLLBACK;

-- -----------------------------------------------------------------------------
-- RESUMO
-- -----------------------------------------------------------------------------
SELECT (SELECT last_value FROM pg_temp.b2b_passed)  - 1 AS testes_aprovados,
       (SELECT last_value FROM pg_temp.b2b_failed)  - 1 AS testes_reprovados,
       (SELECT last_value FROM pg_temp.b2b_skipped) - 1 AS testes_ignorados,
       12 AS testes_previstos;
