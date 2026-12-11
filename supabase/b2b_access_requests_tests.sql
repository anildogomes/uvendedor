-- =============================================================================
-- ETAPA 4 — TESTES DO CADASTRO GLOBAL E DA SOLICITAÇÃO/ APROVAÇÃO DE ACESSO
-- =============================================================================
-- Arquivo : supabase/b2b_access_requests_tests.sql
-- Objetivo: provar, no próprio banco, que
--   (T01) o cadastro global do lojista é criado UMA ÚNICA VEZ (uma conta =
--          um perfil) e não cria duplicidade nem cadastros por distribuidora;
--   (T02) a solicitação cria o vínculo `pending` e NÃO duplica solicitação;
--   (T03) a decisão numa distribuidora NÃO altera o vínculo na outra;
--   (T04) rejeição + nova solicitação reabre o MESMO vínculo como `pending`,
--          preservando o histórico anterior (nada é apagado);
--   (T05) bloqueio comercial impede nova solicitação pelo lojista;
--   (T06) a reativação devolve para `pending` (NUNCA aprovação automática);
--   (T07) somente o OWNER da PRÓPRIA distribuidora decide;
--   (T08) vendedor (SELLER) NÃO decide e NÃO vê a fila de solicitações;
--   (T09) a fila é da própria distribuidora, com filtro/paginação no banco;
--   (T10) o estado visto pelo lojista (mensagens) confere com o vínculo;
--   (T11) só o vínculo `approved` libera preço protegido;
--   (T12) o fluxo não duplica usuários, não cria `memberships` e não altera o
--          login administrativo.
--
-- -----------------------------------------------------------------------------
-- COMO EXECUTAR
--   1) Aplicar antes as migrations da Etapa 2 (4), da Etapa 3 (5) e da
--      Etapa 4 (1): 20261207140000_b2b_access_requests_workflow.sql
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
--   - As permissões alternadas (lojista / OWNER / vendedor) são simuladas com
--     `SET LOCAL ROLE authenticated` + `request.jwt.claims` (mesmo mecanismo do
--     PostgREST).
--   - Os contadores usam sequências temporárias: `nextval` NÃO é desfeito em
--     ROLLBACK, então o resultado dos testes é preservado.
--
-- FIXTURES
--   Descobertos automaticamente: duas distribuidoras com loja ativa e não
--   bloqueada, um OWNER em cada, um vendedor na primeira, dois lojistas
--   (perfis globais ativos, sem vínculo com as distribuidoras) e um usuário do
--   Auth ainda SEM perfil global (para provar a criação única do cadastro).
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
  v_um          uuid;
  v_dois        uuid;
  v_admin_um    uuid;
  v_admin_dois  uuid;
  v_seller_um   uuid;
  v_user_a      uuid;
  v_user_b      uuid;
  v_user_novo   uuid;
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

  -- 1.2 OWNER ativo de cada distribuidora (quem aprova/rejeita).
  SELECT m.user_id INTO v_admin_um
    FROM public.memberships m
   WHERE m.company_id = v_um AND m.status = 'ACTIVE' AND m.role = 'OWNER'
   LIMIT 1;
  PERFORM set_config('b2b.admin_um', COALESCE(v_admin_um::text, ''), false);

  SELECT m.user_id INTO v_admin_dois
    FROM public.memberships m
   WHERE m.company_id = v_dois AND m.status = 'ACTIVE' AND m.role = 'OWNER'
   LIMIT 1;
  PERFORM set_config('b2b.admin_dois', COALESCE(v_admin_dois::text, ''), false);

  -- 1.3 Vendedor (SELLER, sem cargo de gerente) da Distribuidora Um.
  SELECT m.user_id INTO v_seller_um
    FROM public.memberships m
   WHERE m.company_id = v_um
     AND m.status = 'ACTIVE'
     AND m.role = 'SELLER'
     AND COALESCE(m.is_manager, false) = false
   LIMIT 1;
  PERFORM set_config('b2b.seller_um', COALESCE(v_seller_um::text, ''), false);

  -- 1.4 Dois lojistas (perfil global ativo, sem vínculo com as distribuidoras).
  SELECT cp.user_id INTO v_user_a
    FROM public.customer_profiles cp
   WHERE cp.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.user_id = cp.user_id
                        AND m.company_id IN (v_um, v_dois))
   ORDER BY cp.created_at, cp.id
   LIMIT 1;
  PERFORM set_config('b2b.user_a', COALESCE(v_user_a::text, ''), false);

  SELECT cp.user_id INTO v_user_b
    FROM public.customer_profiles cp
   WHERE cp.status = 'active'
     AND cp.user_id IS DISTINCT FROM v_user_a
     AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.user_id = cp.user_id
                        AND m.company_id IN (v_um, v_dois))
   ORDER BY cp.created_at, cp.id
   LIMIT 1;
  PERFORM set_config('b2b.user_b', COALESCE(v_user_b::text, ''), false);

  -- 1.5 Usuário do Auth SEM perfil global (cadastro global ainda não criado).
  SELECT u.id INTO v_user_novo
    FROM auth.users u
   WHERE u.email IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.user_id = u.id)
     AND NOT EXISTS (SELECT 1 FROM public.customer_profiles cp
                      WHERE lower(cp.email) = lower(u.email))
     AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.user_id = u.id AND m.company_id IN (v_um, v_dois))
   ORDER BY u.created_at, u.id
   LIMIT 1;
  PERFORM set_config('b2b.user_novo', COALESCE(v_user_novo::text, ''), false);

  RAISE NOTICE '[b2b] Distribuidora Um   = %', COALESCE(v_um::text, '(ausente)');
  RAISE NOTICE '[b2b] Distribuidora Dois = %', COALESCE(v_dois::text, '(ausente)');
  RAISE NOTICE '[b2b] OWNER Um=% | OWNER Dois=% | Vendedor Um=%',
    COALESCE(v_admin_um::text,'(ausente)'),
    COALESCE(v_admin_dois::text,'(ausente)'),
    COALESCE(v_seller_um::text,'(ausente)');
  RAISE NOTICE '[b2b] Lojista A=% | Lojista B=% | Lojista sem cadastro=%',
    COALESCE(v_user_a::text,'(ausente)'),
    COALESCE(v_user_b::text,'(ausente)'),
    COALESCE(v_user_novo::text,'(ausente)');
END $fix$;

-- -----------------------------------------------------------------------------
-- 2) AJUDANTES DE PREPARAÇÃO (rodam com privilégio do dono da função:
--    preparam o cenário DENTRO da transação do teste, que é revertida)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.b2b4_prepare(
  p_user       uuid,
  p_um         uuid,
  p_dois       uuid,
  p_um_status  text,
  p_dois_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_profile uuid;
  v_link   uuid;
BEGIN
  SELECT cp.id INTO v_profile
    FROM public.customer_profiles cp
   WHERE cp.user_id = p_user;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Lojista sem perfil global: %', p_user;
  END IF;

  -- Limpa apenas os vínculos deste lojista (dentro da transação do teste).
  DELETE FROM public.distributor_customers dc
   WHERE dc.customer_id = v_profile
     AND dc.company_id IN (p_um, p_dois);

  IF p_um_status IS NOT NULL AND p_um_status <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_um, v_profile)
    RETURNING id INTO v_link;
    PERFORM set_config('b2b4.link_um', v_link::text, true);
    IF p_um_status <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_um_status::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
  ELSE
    PERFORM set_config('b2b4.link_um', '', true);
  END IF;

  IF p_dois_status IS NOT NULL AND p_dois_status <> 'none' THEN
    INSERT INTO public.distributor_customers (company_id, customer_id)
    VALUES (p_dois, v_profile)
    RETURNING id INTO v_link;
    PERFORM set_config('b2b4.link_dois', v_link::text, true);
    IF p_dois_status <> 'pending' THEN
      UPDATE public.distributor_customers
         SET status = p_dois_status::public.distributor_customer_status
       WHERE id = v_link;
    END IF;
  ELSE
    PERFORM set_config('b2b4.link_dois', '', true);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.b2b4_link(p_user uuid, p_company uuid)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT dc.id
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = p_company
     AND cp.user_id = p_user
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION pg_temp.b2b4_status(p_link uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT dc.status::text FROM public.distributor_customers dc WHERE dc.id = p_link;
$$;

CREATE OR REPLACE FUNCTION pg_temp.b2b4_set_status(p_link uuid, p_status text, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.distributor_customers
     SET status = p_status::public.distributor_customer_status,
         decision_reason = p_reason
   WHERE id = p_link;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.b2b4_count_links(p_company uuid, p_user uuid DEFAULT NULL)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT count(*)
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
   WHERE dc.company_id = p_company
     AND (p_user IS NULL OR cp.user_id = p_user);
$$;

-- Lista os vínculos de uma distribuidora ignorando o RLS do ator de teste
-- (usado para conferir o escopo da fila sem depender das policies).
CREATE OR REPLACE FUNCTION pg_temp.b2b4_links(p_company uuid)
RETURNS uuid[]
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT coalesce(array_agg(dc.id), ARRAY[]::uuid[])
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company;
$$;

CREATE OR REPLACE FUNCTION pg_temp.b2b4_count_auth_users(p_email text)
RETURNS bigint
LANGUAGE sql
SECURITY DEFINER
AS $$
  SELECT count(*) FROM auth.users WHERE lower(email) = lower(p_email);
$$;

-- =============================================================================
-- T01 — Cadastro global criado UMA ÚNICA VEZ (uma conta = um perfil)
-- =============================================================================
BEGIN;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user  uuid := nullif(current_setting('b2b.user_novo', true), '')::uuid;
  v_id1   uuid;
  v_id2   uuid;
  v_cnt   bigint := 0;
  v_email text;
BEGIN
  IF v_user IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T01] SKIP — falta fixture: um usuário do Auth sem perfil global.';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = v_user;

  v_id1 := public.b2b_ensure_customer_profile();
  v_id2 := public.b2b_ensure_customer_profile();

  IF v_id1 IS NULL OR v_id2 IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — b2b_ensure_customer_profile não devolveu o perfil.';
    RETURN;
  END IF;

  IF v_id1 IS DISTINCT FROM v_id2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o cadastro global foi criado mais de uma vez.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_cnt
    FROM public.customer_profiles cp
   WHERE cp.user_id = v_user;

  IF v_cnt <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o lojista ficou com % perfil(is) global(is).', v_cnt;
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.customer_profiles cp
     WHERE cp.id = v_id1 AND cp.email IS NOT NULL AND btrim(cp.name) <> ''
  ) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T01] FAIL — o perfil global ficou sem e-mail/nome preenchidos.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T01] PASS — cadastro global único e idempotente (perfil=%, e-mail=%).',
    v_id1, v_email;
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — Solicitação cria vínculo `pending` e NÃO duplica solicitação
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'none', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user  uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_um    uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link1 uuid;
  v_link2 uuid;
  v_cnt   bigint := 0;
  v_status text;
  v_can   boolean;
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T02] SKIP — faltam fixtures (lojista A / Distribuidora Um).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_link1 := public.b2b_request_distributor_access(v_um);
  v_link2 := public.b2b_request_distributor_access(v_um);

  IF v_link1 IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a solicitação não devolveu vínculo.';
    RETURN;
  END IF;

  IF v_link1 IS DISTINCT FROM v_link2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a solicitação foi duplicada (dois vínculos).';
    RETURN;
  END IF;

  SELECT count(*) INTO v_cnt
    FROM public.distributor_customers dc
   WHERE dc.company_id = v_um
     AND dc.customer_id = public.b2b_current_customer_profile();

  IF v_cnt <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — existem % vínculo(s) para o mesmo par lojista/distribuidora.', v_cnt;
    RETURN;
  END IF;

  v_status := pg_temp.b2b4_status(v_link1);
  IF v_status IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — a solicitação nasceu com status % (esperado pending).', v_status;
    RETURN;
  END IF;

  SELECT s.can_request INTO v_can
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_can THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T02] FAIL — can_request = true com solicitação em andamento.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T02] PASS — solicitação única, vínculo % criado como pending.', v_link1;
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Independência: decidir na Um NÃO altera o vínculo na Dois
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'pending');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_admin_um   uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_admin_dois uuid := nullif(current_setting('b2b.admin_dois', true), '')::uuid;
  v_um     uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois   uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_user   uuid := nullif(current_setting('b2b.user_a', true), '')::uuid;
  v_link_um   uuid;
  v_link_dois uuid;
  v_st text;
BEGIN
  IF v_admin_um IS NULL OR v_admin_dois IS NULL OR v_um IS NULL OR v_dois IS NULL
     OR v_user IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T03] SKIP — faltam fixtures (OWNER das duas distribuidoras / lojista A).';
    RETURN;
  END IF;

  v_link_um   := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  v_link_dois := nullif(current_setting('b2b4.link_dois', true), '')::uuid;

  IF v_link_um IS NULL OR v_link_dois IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T03] SKIP — o cenário (dois vínculos pendentes) não foi preparado.';
    RETURN;
  END IF;

  -- (a) Aprovar na Um.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);
  v_st := public.b2b_update_distributor_access(v_link_um, 'approve', 'Aprovado na Um');
  IF v_st IS DISTINCT FROM 'approved' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — a aprovação na Um retornou %.', v_st;
    RETURN;
  END IF;

  IF pg_temp.b2b4_status(v_link_dois) IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — a aprovação na Um alterou o vínculo na Dois (%).',
      pg_temp.b2b4_status(v_link_dois);
    RETURN;
  END IF;

  -- (b) Rejeitar na Dois.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_dois, 'role', 'authenticated')::text, true);
  v_st := public.b2b_update_distributor_access(v_link_dois, 'reject', 'Rejeitado na Dois');
  IF v_st IS DISTINCT FROM 'rejected' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — a rejeição na Dois retornou %.', v_st;
    RETURN;
  END IF;

  IF pg_temp.b2b4_status(v_link_um) IS DISTINCT FROM 'approved' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T03] FAIL — a rejeição na Dois alterou o vínculo na Um (%).',
      pg_temp.b2b4_status(v_link_um);
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T03] PASS — Um=approved e Dois=rejected: decisões independentes.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T04 — Rejeição + nova solicitação: MESMO vínculo, `pending`, histórico intacto
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user     uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_admin_um uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link     uuid;
  v_novo     uuid;
  v_status   text;
  v_rejected timestamptz;
  v_hist     bigint := 0;
  v_hist_rej bigint := 0;
  v_motivo   text;
BEGIN
  IF v_user IS NULL OR v_admin_um IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T04] SKIP — faltam fixtures (lojista B / OWNER da Um).';
    RETURN;
  END IF;

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T04] SKIP — o cenário (vínculo pendente) não foi preparado.';
    RETURN;
  END IF;

  -- (a) A distribuidora rejeita com justificativa.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);
  PERFORM public.b2b_update_distributor_access(v_link, 'reject', 'Documentação incompleta');

  IF pg_temp.b2b4_status(v_link) IS DISTINCT FROM 'rejected' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — a rejeição não foi registrada.';
    RETURN;
  END IF;

  SELECT dc.rejected_at INTO v_rejected
    FROM public.distributor_customers dc WHERE dc.id = v_link;

  -- (b) O lojista solicita de novo.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_novo := public.b2b_request_distributor_access(v_um);

  IF v_novo IS DISTINCT FROM v_link THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — a re-solicitação criou um NOVO vínculo (histórico quebrado).';
    RETURN;
  END IF;

  v_status := pg_temp.b2b4_status(v_link);
  IF v_status IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — a re-solicitação não reopenou como pending (%).', v_status;
    RETURN;
  END IF;

  -- (c) A rejeição anterior NÃO foi apagada.
  SELECT dc.rejected_at INTO v_rejected
    FROM public.distributor_customers dc WHERE dc.id = v_link;
  IF v_rejected IS NULL THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — a data da rejeição anterior foi apagada.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_hist
    FROM public.distributor_customer_status_history h
   WHERE h.distributor_customer_id = v_link;

  SELECT count(*) INTO v_hist_rej
    FROM public.distributor_customer_status_history h
   WHERE h.distributor_customer_id = v_link
     AND h.new_status = 'rejected';

  SELECT h.reason INTO v_motivo
    FROM public.distributor_customer_status_history h
   WHERE h.distributor_customer_id = v_link
     AND h.new_status = 'rejected'
   ORDER BY h.created_at DESC
   LIMIT 1;

  IF v_hist_rej < 1 OR v_hist < 2 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o histórico anterior não foi preservado (linhas=%, rejeições=%).',
      v_hist, v_hist_rej;
    RETURN;
  END IF;

  IF v_motivo IS DISTINCT FROM 'Documentação incompleta' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T04] FAIL — o motivo da rejeição não foi preservado no histórico (%).', v_motivo;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T04] PASS — re-solicitação reabriu o MESMO vínculo como pending, histórico preservado (linhas=%, motivo=%).',
    v_hist, v_motivo;
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — Bloqueio comercial impede nova solicitação pelo lojista
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'approved', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user     uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_admin_um uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link     uuid;
  v_negado   boolean := false;
  v_erro     text := '';
  v_status   text;
  v_can      boolean := true;
  v_motivo   text;
BEGIN
  IF v_user IS NULL OR v_admin_um IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T05] SKIP — faltam fixtures (lojista B / OWNER da Um).';
    RETURN;
  END IF;

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T05] SKIP — o cenário (vínculo aprovado) não foi preparado.';
    RETURN;
  END IF;

  -- (a) A distribuidora bloqueia o lojista.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);
  PERFORM public.b2b_update_distributor_access(v_link, 'block', 'Inadimplência');

  IF pg_temp.b2b4_status(v_link) IS DISTINCT FROM 'blocked' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o bloqueio não foi registrado.';
    RETURN;
  END IF;

  -- (b) O lojista tenta solicitar de novo: deve ser NEGADO.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_request_distributor_access(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o lojista bloqueado conseguiu solicitar acesso de novo.';
    RETURN;
  END IF;

  -- (c) A mensagem vista pelo lojista é de "acesso bloqueado".
  SELECT s.status, s.can_request, s.decision_reason
    INTO v_status, v_can, v_motivo
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_status IS DISTINCT FROM 'blocked' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — o estado devolvido ao lojista é % (esperado blocked).', v_status;
    RETURN;
  END IF;

  IF v_can THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T05] FAIL — can_request = true para um lojista bloqueado.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T05] PASS — bloqueio impediu nova solicitação (negado: %; motivo=%).',
    left(v_erro, 80), v_motivo;
END $t$;
ROLLBACK;

-- =============================================================================
-- T06 — Reativação devolve para `pending` (NUNCA aprovação automática)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'blocked', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user     uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_admin_um uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link     uuid;
  v_st       text;
  v_motivo   text;
  v_preco_ok boolean;
BEGIN
  IF v_user IS NULL OR v_admin_um IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T06] SKIP — faltam fixtures (lojista B / OWNER da Um).';
    RETURN;
  END IF;

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T06] SKIP — o cenário (vínculo bloqueado) não foi preparado.';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);
  v_st := public.b2b_update_distributor_access(v_link, 'reactivate', 'Cliente regularizado');

  IF v_st IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — a reativação retornou % (esperado pending, nunca approved).', v_st;
    RETURN;
  END IF;

  SELECT dc.decision_reason INTO v_motivo
    FROM public.distributor_customers dc WHERE dc.id = v_link;

  IF v_motivo IS DISTINCT FROM 'Cliente regularizado' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — o motivo da reativação não foi preservado (%).', v_motivo;
    RETURN;
  END IF;

  -- O lojista NÃO tem preço protegido antes da nova aprovação.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  v_preco_ok := public.b2b_can_view_protected_price(v_um);
  IF v_preco_ok THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T06] FAIL — a reativação liberou preço protegido sem nova aprovação.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T06] PASS — reativação devolveu para pending (motivo preservado: %).', v_motivo;
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — Somente o OWNER da PRÓPRIA distribuidora decide
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user       uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_admin_um   uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_admin_dois uuid := nullif(current_setting('b2b.admin_dois', true), '')::uuid;
  v_um         uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link       uuid;
  v_negado     boolean := false;
  v_erro       text := '';
  v_st         text;
BEGIN
  IF v_user IS NULL OR v_admin_um IS NULL OR v_admin_dois IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T07] SKIP — faltam fixtures (OWNER das duas distribuidoras / lojista B).';
    RETURN;
  END IF;

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T07] SKIP — o cenário (vínculo pendente) não foi preparado.';
    RETURN;
  END IF;

  -- (a) O OWNER da OUTRA distribuidora tenta decidir: deve ser NEGADO.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_dois, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.b2b_update_distributor_access(v_link, 'approve', 'Tentativa indevida');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o OWNER da outra distribuidora decidiu o acesso.';
    RETURN;
  END IF;

  IF pg_temp.b2b4_status(v_link) IS DISTINCT FROM 'pending' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — a tentativa indevida alterou o status do vínculo.';
    RETURN;
  END IF;

  -- (b) O lojista tenta decidir: deve ser NEGADO.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM public.b2b_update_distributor_access(v_link, 'approve', 'Auto-aprovação');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o lojista aprovou o próprio acesso.';
    RETURN;
  END IF;

  -- (c) O OWNER da própria distribuidora decide: deve FUNCIONAR.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);
  v_st := public.b2b_update_distributor_access(v_link, 'approve', 'Aprovado pelo gestor');
  IF v_st IS DISTINCT FROM 'approved' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T07] FAIL — o OWNER da própria distribuidora não conseguiu aprovar (%).', v_st;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T07] PASS — decisão restrita ao OWNER da própria distribuidora (negado: %).',
    left(v_erro, 80);
END $t$;
ROLLBACK;

-- =============================================================================
-- T08 — Vendedor NÃO decide e NÃO vê a fila de solicitações
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user      uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_seller    uuid := nullif(current_setting('b2b.seller_um', true), '')::uuid;
  v_um        uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link      uuid;
  v_negado    boolean := false;
  v_erro      text := '';
  v_linhas    bigint := 0;
BEGIN
  IF v_user IS NULL OR v_seller IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T08] SKIP — faltam fixtures (vendedor SELLER na Um / lojista B).';
    RETURN;
  END IF;

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T08] SKIP — o cenário (vínculo pendente) não foi preparado.';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_seller, 'role', 'authenticated')::text, true);

  -- (a) Decidir: deve ser NEGADO (vendedor não recebe a permissão sozinho).
  BEGIN
    PERFORM public.b2b_update_distributor_access(v_link, 'approve', 'Auto-aprovação do vendedor');
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o vendedor aprovou o acesso sem permissão explícita.';
    RETURN;
  END IF;

  -- (b) Ver a fila: deve ser NEGADO.
  BEGIN
    SELECT count(*) INTO v_linhas FROM public.b2b_list_access_requests(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T08] FAIL — o vendedor leu a fila de solicitações (% linhas).', v_linhas;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T08] PASS — vendedor sem permissão não decide e não vê a fila (negado: %).',
    left(v_erro, 80);
END $t$;
ROLLBACK;

-- =============================================================================
-- T09 — Fila da distribuidora: escopo, filtro e paginação no banco
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_admin_um uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois     uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_user     uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_email    text;
  v_total    bigint := 0;
  v_total_all bigint := 0;
  v_filtrado bigint := 0;
  v_um_links bigint := 0;
  v_dois_links bigint := 0;
  v_outra    bigint := 0;
  v_negado   boolean := false;
  v_erro     text := '';
  v_pagina   bigint := 0;
BEGIN
  IF v_admin_um IS NULL OR v_um IS NULL OR v_dois IS NULL OR v_user IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T09] SKIP — faltam fixtures (OWNER da Um / lojista B).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_admin_um, 'role', 'authenticated')::text, true);

  SELECT cp.email INTO v_email
    FROM public.customer_profiles cp WHERE cp.user_id = v_user;

  -- (a) A fila do OWNER da Um traz exatamente os vínculos da Um.
  --     total_count vem do banco (count(*) OVER ()), sem truncar pelo limite.
  v_um_links   := pg_temp.b2b4_count_links(v_um);
  v_dois_links := pg_temp.b2b4_count_links(v_dois);

  SELECT count(*), max(total_count) INTO v_total, v_total_all
    FROM public.b2b_list_access_requests(v_um, NULL, NULL, 200, 0);

  IF v_total <> v_um_links OR v_total_all <> v_um_links THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — a fila da Um trouxe % linha(s) (total_count=% ) para % vínculo(s) da Um.',
      v_total, v_total_all, v_um_links;
    RETURN;
  END IF;

  -- (b) Nenhum vínculo da outra distribuidora aparece na fila.
  SELECT count(*) INTO v_outra
    FROM public.b2b_list_access_requests(v_um, NULL, NULL, 200, 0) q
   WHERE q.link_id = ANY (pg_temp.b2b4_links(v_dois));

  IF v_outra > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — a fila da Um expôs % vínculo(s) da Dois.', v_outra;
    RETURN;
  END IF;

  -- (c) Filtro por situação roda no banco.
  SELECT count(*) INTO v_filtrado
    FROM public.b2b_list_access_requests(v_um, 'approved');

  IF v_filtrado > 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o filtro por situação devolveu % linha(s) approved inexistentes.', v_filtrado;
    RETURN;
  END IF;

  -- (d) Busca por e-mail do lojista encontra exatamente 1 linha.
  SELECT count(*) INTO v_filtrado
    FROM public.b2b_list_access_requests(v_um, NULL, v_email);

  IF v_filtrado <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — a busca por e-mail devolveu % linha(s) (esperado 1).', v_filtrado;
    RETURN;
  END IF;

  -- (e) Paginação: limite 1 devolve 1 linha.
  SELECT count(*) INTO v_pagina
    FROM public.b2b_list_access_requests(v_um, NULL, NULL, 1, 0);

  IF v_pagina > 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o limite de paginação devolveu % linha(s).', v_pagina;
    RETURN;
  END IF;

  -- (f) Lojista (não membro) não vê a fila.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  BEGIN
    SELECT count(*) INTO v_total FROM public.b2b_list_access_requests(v_um);
  EXCEPTION WHEN OTHERS THEN
    v_negado := true;
    v_erro := SQLERRM;
  END;

  IF NOT v_negado THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T09] FAIL — o lojista leu a fila de solicitações da distribuidora.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T09] PASS — fila escopada na distribuidora, filtro e paginação no banco (negado ao lojista: %).',
    left(v_erro, 70);
END $t$;
ROLLBACK;

-- =============================================================================
-- T10 — Mensagens/estado vistos pelo lojista (uma tela por situação)
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'none', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user     uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um       uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_status   text;
  v_can      boolean;
  v_motivo   text;
  v_link     uuid;
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T10] SKIP — faltam fixtures (lojista B / Distribuidora Um).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) Sem vínculo: estado `none` e pode solicitar.
  SELECT s.status, s.can_request INTO v_status, v_can
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_status IS DISTINCT FROM 'none' OR v_can IS NOT TRUE THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — estado sem vínculo = % (can_request=%).', v_status, v_can;
    RETURN;
  END IF;

  -- (b) Solicitação feita: estado `pending`, não pode solicitar de novo.
  PERFORM public.b2b_request_distributor_access(v_um);
  SELECT s.status, s.can_request INTO v_status, v_can
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_status IS DISTINCT FROM 'pending' OR v_can IS NOT FALSE THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — estado pendente = % (can_request=%).', v_status, v_can;
    RETURN;
  END IF;

  -- (c) Rejeitado: pode solicitar de novo e o motivo anterior é informado.
  v_link := pg_temp.b2b4_link(v_user, v_um);
  PERFORM pg_temp.b2b4_set_status(v_link, 'rejected', 'Sem contrato');

  SELECT s.status, s.can_request, s.previous_reason INTO v_status, v_can, v_motivo
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_status IS DISTINCT FROM 'rejected' OR v_can IS NOT TRUE THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — estado rejeitado = % (can_request=%).', v_status, v_can;
    RETURN;
  END IF;

  IF v_motivo IS DISTINCT FROM 'Sem contrato' THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — o motivo da rejeição não foi informado ao lojista (%).', v_motivo;
    RETURN;
  END IF;

  -- (d) Aprovado: não pode solicitar de novo (já tem acesso).
  PERFORM pg_temp.b2b4_set_status(v_link, 'approved', 'Aprovado');
  SELECT s.status, s.can_request INTO v_status, v_can
    FROM public.b2b_customer_access_state(v_um) s;

  IF v_status IS DISTINCT FROM 'approved' OR v_can IS NOT FALSE THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T10] FAIL — estado aprovado = % (can_request=%).', v_status, v_can;
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T10] PASS — estados none/pending/rejected/approved conferem com as mensagens do painel.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T11 — Só o vínculo `approved` libera preço protegido
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'pending', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um   uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_link uuid;
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T11] SKIP — faltam fixtures (lojista B / Distribuidora Um).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  v_link := nullif(current_setting('b2b4.link_um', true), '')::uuid;
  IF v_link IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T11] SKIP — o cenário (vínculo pendente) não foi preparado.';
    RETURN;
  END IF;

  IF public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — vínculo pending liberou preço protegido.';
    RETURN;
  END IF;

  PERFORM pg_temp.b2b4_set_status(v_link, 'rejected', 'Negado');
  IF public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — vínculo rejected liberou preço protegido.';
    RETURN;
  END IF;

  PERFORM pg_temp.b2b4_set_status(v_link, 'blocked', 'Bloqueado');
  IF public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — vínculo blocked liberou preço protegido.';
    RETURN;
  END IF;

  PERFORM pg_temp.b2b4_set_status(v_link, 'approved', 'Aprovado');
  IF NOT public.b2b_can_view_protected_price(v_um) THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T11] FAIL — vínculo approved NÃO liberou preço protegido.';
    RETURN;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T11] PASS — preço protegido apenas com vínculo approved.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T12 — O fluxo não duplica usuários, não cria memberships e não altera o
--       login administrativo
-- =============================================================================
BEGIN;
DO $s$
DECLARE v_user uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
BEGIN
  IF v_user IS NOT NULL THEN
    PERFORM pg_temp.b2b4_prepare(
      v_user,
      nullif(current_setting('b2b.company_um', true), '')::uuid,
      nullif(current_setting('b2b.company_dois', true), '')::uuid,
      'none', 'none');
  END IF;
END $s$;
SET LOCAL ROLE authenticated;
DO $t$
DECLARE
  v_user    uuid := nullif(current_setting('b2b.user_b', true), '')::uuid;
  v_um      uuid := nullif(current_setting('b2b.company_um', true), '')::uuid;
  v_dois    uuid := nullif(current_setting('b2b.company_dois', true), '')::uuid;
  v_email   text;
  v_users   bigint := 0;
  v_perfis  bigint := 0;
  v_membros bigint := 0;
  v_admin   uuid := nullif(current_setting('b2b.admin_um', true), '')::uuid;
  v_admin_st text;
BEGIN
  IF v_user IS NULL OR v_um IS NULL THEN
    PERFORM nextval('pg_temp.b2b_skipped');
    RAISE NOTICE '[b2b][T12] SKIP — faltam fixtures (lojista B / Distribuidora Um).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  -- (a) O lojista solicita acesso às DUAS distribuidoras.
  PERFORM public.b2b_request_distributor_access(v_um);
  IF v_dois IS NOT NULL THEN
    PERFORM public.b2b_request_distributor_access(v_dois);
  END IF;

  SELECT cp.email INTO v_email FROM public.customer_profiles cp WHERE cp.user_id = v_user;

  -- (b) Uma conta = um usuário do Auth = um perfil global.
  v_users := pg_temp.b2b4_count_auth_users(v_email);
  IF v_users <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o lojista ficou com % usuário(s) do Auth.', v_users;
    RETURN;
  END IF;

  SELECT count(*) INTO v_perfis
    FROM public.customer_profiles cp
   WHERE cp.user_id = v_user;

  IF v_perfis <> 1 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o lojista ficou com % perfil(is) global(is) após solicitar em 2 distribuidoras.', v_perfis;
    RETURN;
  END IF;

  -- (c) Clientes externos NÃO viram membros (memberships) nem ganham papel.
  SELECT count(*) INTO v_membros
    FROM public.memberships m
   WHERE m.user_id = v_user;

  IF v_membros <> 0 THEN
    PERFORM nextval('pg_temp.b2b_failed');
    RAISE NOTICE '[b2b][T12] FAIL — o lojista externo ganhou % membership(s).', v_membros;
    RETURN;
  END IF;

  -- (d) O login administrativo continua intacto.
  IF v_admin IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
    SELECT m.status::text INTO v_admin_st
      FROM public.memberships m
     WHERE m.user_id = v_admin AND m.company_id = v_um
     LIMIT 1;

    IF v_admin_st IS DISTINCT FROM 'ACTIVE' THEN
      PERFORM nextval('pg_temp.b2b_failed');
      RAISE NOTICE '[b2b][T12] FAIL — o login administrativo da Um foi alterado (%).', v_admin_st;
      RETURN;
    END IF;
  END IF;

  PERFORM nextval('pg_temp.b2b_passed');
  RAISE NOTICE '[b2b][T12] PASS — 1 usuário do Auth, 1 perfil global, 0 memberships e login administrativo intacto.';
END $t$;
ROLLBACK;

-- =============================================================================
-- RESUMO
-- =============================================================================
SELECT (SELECT last_value FROM pg_temp.b2b_passed)  - 1 AS testes_aprovados,
       (SELECT last_value FROM pg_temp.b2b_failed)  - 1 AS testes_reprovados,
       (SELECT last_value FROM pg_temp.b2b_skipped) - 1 AS testes_ignorados,
       12 AS testes_previstos;
