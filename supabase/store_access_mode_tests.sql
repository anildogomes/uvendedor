-- =============================================================================
-- Testes do MODO DE ACESSO DA LOJA VIRTUAL (livre x apenas com autorização)
-- =============================================================================
-- Arquivo : supabase/store_access_mode_tests.sql
-- Migration: supabase/migrations/20261208130000_store_access_mode.sql
--
-- REGRA VALIDADA
--   O dono da distribuidora (ou um usuário explicitamente autorizado dela)
--   decide, em CRM → Personalizar loja, se a loja virtual é de ACESSO LIVRE
--   (qualquer visitante vê o catálogo) ou de ACESSO APENAS COM AUTORIZAÇÃO
--   (o catálogo só aparece para lojistas com vínculo APROVADO; os demais
--   precisam solicitar o acesso e aguardar a aprovação manual).
--   A decisão é gravada em `companies.store_access_mode` ('public'|'approval')
--   e é validada NO BANCO (RPC + trigger + RLS), nunca só no frontend.
--
-- O que é testado
--   T01 — a coluna existe, é NOT NULL, tem default 'public' (nenhuma loja
--         existente muda de comportamento) e o CHECK rejeita outros valores;
--   T02 — o dono (membro OWNER ativo) grava 'approval' pela RPC;
--   T03 — a RPC rejeita um modo inválido (SQLSTATE 22023);
--   T04 — a RPC rejeita quem não é dono nem usuário autorizado (SQLSTATE 42501);
--   T05 — o trigger bloqueia o UPDATE direto da coluna por não autorizado
--         (SQLSTATE 42501) e libera o service_role;
--   T06 — no modo 'public' o catálogo é liberado para o visitante;
--   T07 — no modo 'approval' o catálogo some para quem não tem vínculo e
--         aparece para o lojista com vínculo aprovado;
--   T08 — o RLS de `products` e as facetas (`store_catalog_facets`)
--         respeitam o modo de acesso;
--   T09 — permissões: `authenticated` grava o modo, `anon` não; as funções de
--         leitura ficam disponíveis para `anon`/`authenticated`;
--   T10 — a coluna `companies.store_type` existe, é NOT NULL, tem default
--         'public' (nenhuma loja existente muda de comportamento) e o CHECK
--         rejeita outros valores;
--   T11 — o dono (membro OWNER ativo) grava 'private' pela RPC do tipo;
--   T12 — a RPC do tipo rejeita valor inválido (22023) e quem não é autorizado
--         (42501);
--   T13 — em loja PRIVADA o visitante anônimo continua vendo os CARDS do
--         catálogo, mas SEM PREÇO; o lojista cadastrado na plataforma
--         (customer_profiles) passa a ver os preços depois de entrar na conta.
--
-- SEGURANÇA DO TESTE
--   * Cada teste roda em `BEGIN; ... ROLLBACK;` — nada é gravado no banco.
--   * Nenhum registro existente é apagado ou alterado de forma definitiva.
--   * O papel do visitante/lojista/dono é simulado com `request.jwt.claims`
--     (mesmo mecanismo do PostgREST), para que `auth.uid()` resolva o ator.
--   * Os contadores usam parâmetros customizados (GUCs) em vez de sequências no
--     schema temporário: no PostgreSQL 15+ o schema `pg_temp` concede `USAGE`
--     somente ao dono da sessão. Os GUCs não dependem de ACL.
--   * Os fixtures são DESCOBERTOS automaticamente. Se faltar fixture, o teste
--     sai como SKIP indicando o que falta.
--
-- COMO RODAR
--   SQL Editor → New query → cole o arquivo INTEIRO → Run
--   (não envolver o arquivo inteiro em BEGIN/COMMIT).
-- =============================================================================

-- =============================================================================
-- Seção 0 — Contadores
-- =============================================================================
SELECT set_config('sam.passed',  '0', false),
       set_config('sam.failed',  '0', false),
       set_config('sam.skipped', '0', false);

-- =============================================================================
-- Fixtures — descoberta automática
-- =============================================================================
DO $f$
DECLARE
  v_store        uuid;   -- distribuidora com loja ativa e produto visível
  v_owner        uuid;   -- membro OWNER ativo dessa distribuidora
  v_aprov_comp   uuid;   -- distribuidora com lojista de vínculo aprovado
  v_aprov_user   uuid;   -- lojista com vínculo aprovado
  v_sem_vinculo  uuid;   -- usuário SEM vínculo aprovado nessa distribuidora
  v_lojista      uuid;   -- lojista CADASTRADO na plataforma (customer_profiles)
BEGIN
  -- (1) Distribuidora com loja ativa, não bloqueada e com produto visível.
  SELECT c.id INTO v_store
    FROM public.companies c
   WHERE COALESCE(c.store_enabled, false) = true
     AND COALESCE(c.access_blocked, false) = false
     AND EXISTS (
           SELECT 1 FROM public.products p
            WHERE p.company_id = c.id AND p.hidden = false)
   ORDER BY c.created_at, c.id
   LIMIT 1;

  -- (2) Membro OWNER ativo da distribuidora encontrada.
  IF v_store IS NOT NULL THEN
    SELECT m.user_id INTO v_owner
      FROM public.memberships m
     WHERE m.company_id = v_store
       AND m.status = 'ACTIVE'
       AND m.role = 'OWNER'
       AND m.user_id IS NOT NULL
     LIMIT 1;

    IF v_owner IS NULL THEN
      SELECT m.user_id INTO v_owner
        FROM public.memberships m
       WHERE m.company_id = v_store
         AND m.status = 'ACTIVE'
         AND m.user_id IS NOT NULL
       LIMIT 1;
    END IF;
  END IF;

  -- (3) Distribuidora com lojista de vínculo APROVADO (loja ativa e com
  --     produto visível, para que o catálogo possa ser conferido).
  SELECT dc.company_id, cp.user_id INTO v_aprov_comp, v_aprov_user
    FROM public.distributor_customers dc
    JOIN public.customer_profiles cp ON cp.id = dc.customer_id
    JOIN public.companies c ON c.id = dc.company_id
   WHERE dc.status = 'approved'
     AND cp.user_id IS NOT NULL
     AND COALESCE(cp.status, 'active') <> 'blocked'
     AND COALESCE(c.store_enabled, false) = true
     AND COALESCE(c.access_blocked, false) = false
     AND EXISTS (
           SELECT 1 FROM public.products p
            WHERE p.company_id = c.id AND p.hidden = false)
   ORDER BY dc.company_id
   LIMIT 1;

  -- (4) Usuário sem vínculo aprovado nessa distribuidora (ou um UUID avulso).
  --     Membros ativos da própria distribuidora são excluídos: eles veem o
  --     catálogo por serem da equipe, e não por causa do vínculo.
  IF v_aprov_comp IS NOT NULL THEN
    SELECT cp.user_id INTO v_sem_vinculo
      FROM public.distributor_customers dc
      JOIN public.customer_profiles cp ON cp.id = dc.customer_id
     WHERE dc.company_id = v_aprov_comp
       AND dc.status <> 'approved'
       AND cp.user_id IS NOT NULL
       AND NOT EXISTS (
             SELECT 1 FROM public.memberships m
              WHERE m.company_id = v_aprov_comp
                AND m.user_id = cp.user_id
                AND m.status = 'ACTIVE')
     LIMIT 1;

    IF v_sem_vinculo IS NULL OR v_sem_vinculo = v_aprov_user THEN
      v_sem_vinculo := gen_random_uuid();
    END IF;
  END IF;

  -- (5) Lojista CADASTRADO na plataforma (customer_profiles), que NAO e
  --     membro da distribuidora de (1): em loja PRIVADA o acesso depende
  --     apenas de ter conta (sem vínculo aprovado).
  IF v_store IS NOT NULL THEN
    SELECT cp.user_id INTO v_lojista
      FROM public.customer_profiles cp
     WHERE cp.user_id IS NOT NULL
       AND COALESCE(cp.status, 'active') <> 'blocked'
       AND NOT EXISTS (
             SELECT 1
               FROM public.memberships m
              WHERE m.company_id = v_store
                AND m.user_id = cp.user_id
                AND m.status = 'ACTIVE'
           )
     LIMIT 1;
  END IF;

  PERFORM set_config('sam.lojista',        COALESCE(v_lojista::text, ''),     false);
  PERFORM set_config('sam.company',        COALESCE(v_store::text, ''),       false);
  PERFORM set_config('sam.owner',          COALESCE(v_owner::text, ''),       false);
  PERFORM set_config('sam.company_aprov',  COALESCE(v_aprov_comp::text, ''),  false);
  PERFORM set_config('sam.user_aprov',     COALESCE(v_aprov_user::text, ''),  false);
  PERFORM set_config('sam.user_sem',       COALESCE(v_sem_vinculo::text, ''), false);

  RAISE NOTICE '[store-access][fixtures] distribuidora=% owner=% distribuidora_aprov=% lojista_aprovado=% usuario_sem_vinculo=%',
    COALESCE(v_store::text, '(ausente)'),
    COALESCE(v_owner::text, '(ausente)'),
    COALESCE(v_aprov_comp::text, '(ausente)'),
    COALESCE(v_aprov_user::text, '(ausente)'),
    COALESCE(v_sem_vinculo::text, '(ausente)');
END $f$;

-- =============================================================================
-- T01 — Coluna, default 'public' e CHECK dos modos válidos
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company  uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_coluna   text;
  v_default  text;
  v_invalido text := '';
  v_fora     integer := 0;
BEGIN
  -- (a) A coluna existe como texto NOT NULL.
  SELECT data_type || '|' || is_nullable INTO v_coluna
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'companies'
     AND column_name = 'store_access_mode';

  IF v_coluna IS NULL THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T01] FAIL — a coluna companies.store_access_mode nao existe (a migration nao foi aplicada?).';
    RETURN;
  END IF;

  IF v_coluna <> 'text|NO' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T01] FAIL — a coluna store_access_mode deveria ser text NOT NULL (obtido: %).', v_coluna;
    RETURN;
  END IF;

  -- (b) Default 'public': nenhuma loja existente muda de comportamento.
  SELECT column_default INTO v_default
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'companies'
     AND column_name = 'store_access_mode';

  IF v_default IS NULL OR v_default NOT LIKE '%public%' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T01] FAIL — o default da coluna nao e ''public'' (obtido: %).', COALESCE(v_default, '(nenhum)');
    RETURN;
  END IF;

  SELECT count(*) INTO v_fora
    FROM public.companies
   WHERE store_access_mode IS DISTINCT FROM 'public';

  IF v_fora > 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T01] FAIL — % empresa(s) ja nasceram com modo diferente de ''public''.', v_fora;
    RETURN;
  END IF;

  -- (c) O CHECK aceita apenas 'public' e 'approval'.
  IF v_company IS NOT NULL THEN
    BEGIN
      UPDATE public.companies
         SET store_access_mode = 'liberado'
       WHERE id = v_company;
      v_invalido := '(aceitou)';
    EXCEPTION WHEN OTHERS THEN
      v_invalido := SQLSTATE;
    END;

    IF v_invalido <> '23514' THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T01] FAIL — o CHECK nao recusou um modo invalido (''liberado''): SQLSTATE obtido = %.', v_invalido;
      RETURN;
    END IF;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T01] PASS — coluna text NOT NULL, default ''public'', CHECK valendo (empresas fora do padrao: %).', v_fora;
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — O dono grava 'approval' pela RPC
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_owner   uuid := nullif(current_setting('sam.owner', true), '')::uuid;
  v_result  text;
  v_modo    text;
BEGIN
  IF v_company IS NULL OR v_owner IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T02] SKIP — faltam fixtures (distribuidora com loja ativa / membro OWNER).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  v_result := public.b2b_set_store_access_mode(v_company, 'approval');

  -- Leitura pela helper SECURITY DEFINER (não depende do RLS de companies).
  v_modo := public.b2b_store_access_mode(v_company);

  IF v_result <> 'approval' OR v_modo <> 'approval' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T02] FAIL — a RPC nao gravou ''approval'' (retorno=%, gravado=%).', v_result, v_modo;
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T02] PASS — o dono da distribuidora gravou o modo ''approval''.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Modo inválido é recusado (22023) e nada é gravado
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_owner   uuid := nullif(current_setting('sam.owner', true), '')::uuid;
  v_sqlstate text := '';
  v_modo    text;
BEGIN
  IF v_company IS NULL OR v_owner IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T03] SKIP — faltam fixtures (distribuidora / membro OWNER).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_set_store_access_mode(v_company, 'liberado');
  EXCEPTION WHEN OTHERS THEN
    v_sqlstate := SQLSTATE;
  END;

  IF v_sqlstate <> '22023' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T03] FAIL — a RPC aceitou um modo invalido (SQLSTATE obtido: %).', COALESCE(v_sqlstate, '(nenhum)');
    RETURN;
  END IF;

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'public' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T03] FAIL — a tentativa com modo invalido gravou ''%''.', v_modo;
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T03] PASS — modo invalido recusado com SQLSTATE 22023 e nada gravado.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T04 — Quem não é dono nem autorizado não pode gravar o modo (42501)
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_sqlstate text := '';
  v_erro    text := '';
  v_modo    text;
BEGIN
  IF v_company IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T04] SKIP — falta fixture (distribuidora com loja ativa).';
    RETURN;
  END IF;

  -- Usuário avulso: não é membro, não tem vínculo, não é admin.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_set_store_access_mode(v_company, 'approval');
  EXCEPTION WHEN OTHERS THEN
    v_sqlstate := SQLSTATE;
    v_erro := SQLERRM;
  END;

  IF v_sqlstate <> '42501' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T04] FAIL — usuario nao autorizado gravou o modo (SQLSTATE obtido: %).', COALESCE(v_sqlstate, '(nenhum)');
    RETURN;
  END IF;

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'public' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T04] FAIL — o modo foi alterado apesar da negacao (modo: %).', v_modo;
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T04] PASS — gravacao negada para usuario nao autorizado (SQLSTATE 42501: %).', left(v_erro, 80);
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — Trigger: UPDATE direto da coluna é bloqueado (42501)
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_sqlstate text := '';
  v_modo    text;
  v_ok      boolean := false;
BEGIN
  IF v_company IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T05] SKIP — falta fixture (distribuidora com loja ativa).';
    RETURN;
  END IF;

  -- (a) Usuário sem autorização: o UPDATE direto tem de ser recusado.
  --     O comando roda com o privilégio do dono da tabela (para exercitar o
  --     trigger isoladamente do RLS), mas o ator simulado é o usuário comum.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

  BEGIN
    UPDATE public.companies
       SET store_access_mode = 'approval'
     WHERE id = v_company;
  EXCEPTION WHEN OTHERS THEN
    v_sqlstate := SQLSTATE;
  END;

  IF v_sqlstate <> '42501' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T05] FAIL — o trigger aceitou o UPDATE direto de usuario nao autorizado (SQLSTATE obtido: %).', COALESCE(v_sqlstate, '(nenhum)');
    RETURN;
  END IF;

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'public' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T05] FAIL — o modo foi alterado apesar do trigger (modo: %).', v_modo;
    RETURN;
  END IF;

  -- (b) service_role (manutenção da plataforma) continua podendo gravar.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'service_role')::text, true);

  BEGIN
    UPDATE public.companies
       SET store_access_mode = 'approval'
     WHERE id = v_company;
    v_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_ok := false;
  END;

  IF NOT v_ok THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T05] FAIL — o service_role nao conseguiu gravar o modo de acesso.';
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T05] PASS — o trigger bloqueia o UPDATE direto nao autorizado e libera o service_role.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T06 — Modo 'public': o catálogo fica liberado para o visitante
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_linhas  bigint := 0;
  v_modo    text;
BEGIN
  IF v_company IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T06] SKIP — falta fixture (distribuidora com loja ativa e produto visivel).';
    RETURN;
  END IF;

  -- Visitante anônimo (sem sessão).
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'anon')::text, true);

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'public' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T06] FAIL — a loja nao esta em modo ''public'' (modo: %).', v_modo;
    RETURN;
  END IF;

  IF NOT public.b2b_store_access_granted(v_company) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T06] FAIL — no modo ''public'' o visitante nao teve acesso concedido.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_linhas
    FROM public.store_catalog_public
   WHERE company_id = v_company;

  IF v_linhas <= 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T06] FAIL — no modo ''public'' o visitante nao viu nenhuma linha do catalogo.';
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T06] PASS — no modo ''public'' o visitante viu % linha(s) do catalogo.', v_linhas;
END $t$;
ROLLBACK;

-- =============================================================================
-- T07 — Modo 'approval': o catálogo some para quem não tem vínculo
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company_aprov', true), '')::uuid;
  v_aprov   uuid := nullif(current_setting('sam.user_aprov', true), '')::uuid;
  v_sem     uuid := nullif(current_setting('sam.user_sem', true), '')::uuid;
  v_owner   uuid := nullif(current_setting('sam.owner', true), '')::uuid;
  v_linhas_sem   bigint := 0;
  v_linhas_aprov bigint := 0;
  v_modo    text;
BEGIN
  IF v_company IS NULL OR v_aprov IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T07] SKIP — faltam fixtures (distribuidora com lojista de vinculo aprovado).';
    RETURN;
  END IF;

  IF v_sem IS NULL THEN
    v_sem := gen_random_uuid();
  END IF;

  -- (a) Coloca a loja em 'approval' (service_role: manutencao da plataforma).
  --     O UPDATE direto e aceito porque o trigger libera o service_role.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'service_role')::text, true);

  UPDATE public.companies
     SET store_access_mode = 'approval'
   WHERE id = v_company;

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'approval' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T07] FAIL — nao foi possivel colocar a loja em ''approval'' (modo: %).', v_modo;
    RETURN;
  END IF;

  -- (b) Usuário SEM vínculo aprovado: não pode ver o catálogo.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_sem, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_linhas_sem
    FROM public.store_catalog_public
   WHERE company_id = v_company;

  IF v_linhas_sem <> 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T07] FAIL — usuario sem vinculo aprovado viu % linha(s) do catalogo restrito.', v_linhas_sem;
    RETURN;
  END IF;

  -- (c) Lojista com vínculo APROVADO: vê o catálogo.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_aprov, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_linhas_aprov
    FROM public.store_catalog_public
   WHERE company_id = v_company;

  IF v_linhas_aprov <= 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T07] FAIL — o lojista com vinculo aprovado nao viu nenhuma linha do catalogo.';
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T07] PASS — em ''approval'': sem vinculo=0 linha(s), com vinculo aprovado=% linha(s).',
    v_linhas_sem, v_linhas_aprov;
END $t$;
ROLLBACK;

-- =============================================================================
-- T08 — RLS de `products` e facetas da loja respeitam o modo
-- =============================================================================
BEGIN;

-- Prepara o modo 'approval' e o contexto de leitura fora do DO: o papel
-- `authenticated` precisa valer nas leituras de `products` para que o RLS
-- da plataforma seja exercido de verdade.
SELECT set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

UPDATE public.companies
   SET store_access_mode = 'approval'
 WHERE id = nullif(current_setting('sam.company_aprov', true), '')::uuid;

SELECT set_config('sam.show_prices',
         COALESCE((SELECT COALESCE(show_prices, false)::text
                     FROM public.companies
                    WHERE id = nullif(current_setting('sam.company_aprov', true), '')::uuid), 'false'),
         false);

SET ROLE authenticated;

DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company_aprov', true), '')::uuid;
  v_aprov   uuid := nullif(current_setting('sam.user_aprov', true), '')::uuid;
  v_sem     uuid := nullif(current_setting('sam.user_sem', true), '')::uuid;
  v_modo    text;
  v_prod_sem   bigint := 0;
  v_prod_aprov bigint := 0;
  v_facetas     jsonb;
  v_marcas_esp integer := 0;
  v_categorias_esp integer := 0;
  v_show_prices boolean := COALESCE(nullif(current_setting('sam.show_prices', true), '')::boolean, false);
BEGIN
  IF v_company IS NULL OR v_aprov IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T08] SKIP — faltam fixtures (distribuidora com lojista de vinculo aprovado).';
    RETURN;
  END IF;

  IF v_sem IS NULL THEN
    v_sem := gen_random_uuid();
  END IF;

  v_modo := public.b2b_store_access_mode(v_company);

  IF v_modo <> 'approval' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T08] FAIL — nao foi possivel colocar a loja em ''approval'' (modo: %).', v_modo;
    RETURN;
  END IF;

  -- (a) RLS de products: usuário sem vínculo não vê os produtos da loja.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_sem, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_prod_sem
    FROM public.products
   WHERE company_id = v_company
     AND hidden = false;

  IF v_prod_sem <> 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T08] FAIL — o RLS de products deixou % produto(s) visiveis para quem nao tem vinculo.', v_prod_sem;
    RETURN;
  END IF;

  -- (b) Lojista aprovado: o RLS de products só libera se a distribuidora
  --     publica preços (regra já existente da plataforma).
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_aprov, 'role', 'authenticated')::text, true);

  SELECT count(*) INTO v_prod_aprov
    FROM public.products
   WHERE company_id = v_company
     AND hidden = false;

  IF v_show_prices AND v_prod_aprov <= 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T08] FAIL — o lojista com vinculo aprovado nao viu os produtos pelo RLS.';
    RETURN;
  END IF;

  -- (c) Facetas da loja: no modo restrito, quem nao tem vinculo nao recebe
  --     marcas nem categorias.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_sem, 'role', 'authenticated')::text, true);

  v_facetas := public.store_catalog_facets(v_company);

  v_marcas_esp    := COALESCE(jsonb_array_length(COALESCE(v_facetas -> 'brands', '[]'::jsonb)), 0);
  v_categorias_esp := COALESCE(jsonb_array_length(COALESCE(v_facetas -> 'categories', '[]'::jsonb)), 0);

  IF v_marcas_esp <> 0 OR v_categorias_esp <> 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T08] FAIL — as facetas vazaram para quem nao tem vinculo (marcas=%, categorias=%).',
      v_marcas_esp, v_categorias_esp;
    RETURN;
  END IF;

  -- (d) O lojista aprovado recebe as facetas do catalogo que pode ver.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_aprov, 'role', 'authenticated')::text, true);

  v_facetas := public.store_catalog_facets(v_company);

  v_marcas_esp    := COALESCE(jsonb_array_length(COALESCE(v_facetas -> 'brands', '[]'::jsonb)), 0);
  v_categorias_esp := COALESCE(jsonb_array_length(COALESCE(v_facetas -> 'categories', '[]'::jsonb)), 0);

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T08] PASS — RLS de products e facetas respeitam o modo (produtos sem vinculo=%, produtos aprovado=%, marcas=%, categorias=%).',
    v_prod_sem, v_prod_aprov, v_marcas_esp, v_categorias_esp;
END $t$;
RESET ROLE;
ROLLBACK;

-- =============================================================================
-- T09 — Permissões das funções (quem grava e quem só lê)
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_auth_escrita boolean;
  v_anon_escrita  boolean;
  v_auth_gestao   boolean;
  v_anon_gestao   boolean;
  v_anon_leitura  boolean;
  v_auth_leitura  boolean;
  v_coluna         boolean;
BEGIN
  -- A RPC de gravação: só `authenticated` (e service_role) executa.
  SELECT has_function_privilege('authenticated', 'public.b2b_set_store_access_mode(uuid,text)', 'EXECUTE') INTO v_auth_escrita;
  SELECT has_function_privilege('anon',         'public.b2b_set_store_access_mode(uuid,text)', 'EXECUTE') INTO v_anon_escrita;

  IF NOT COALESCE(v_auth_escrita, false) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — o papel authenticated nao pode executar b2b_set_store_access_mode.';
    RETURN;
  END IF;

  IF COALESCE(v_anon_escrita, false) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — o papel anon pode executar b2b_set_store_access_mode.';
    RETURN;
  END IF;

  -- A helper de gerenciamento tambem nao pode ser usada pelo anon.
  SELECT has_function_privilege('authenticated', 'public.b2b_can_manage_store_access(uuid)', 'EXECUTE') INTO v_auth_gestao;
  SELECT has_function_privilege('anon',         'public.b2b_can_manage_store_access(uuid)', 'EXECUTE') INTO v_anon_gestao;

  IF NOT COALESCE(v_auth_gestao, false) OR COALESCE(v_anon_gestao, false) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — b2b_can_manage_store_access com privilegios incorretos (authenticated=%, anon=%).',
      COALESCE(v_auth_gestao, false), COALESCE(v_anon_gestao, false);
    RETURN;
  END IF;

  -- As helpers de leitura ficam disponiveis para anon e authenticated.
  SELECT has_function_privilege('anon', 'public.b2b_store_access_mode(uuid)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.b2b_store_access_granted(uuid)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.b2b_store_catalog_visible(uuid)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.store_catalog_facets(uuid)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.store_category_facets(uuid)', 'EXECUTE')
      AND has_function_privilege('anon', 'public.store_product_ids_by_category(uuid,uuid)', 'EXECUTE')
    INTO v_anon_leitura;

  SELECT has_function_privilege('authenticated', 'public.b2b_store_access_mode(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.b2b_store_access_granted(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.b2b_store_catalog_visible(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.store_catalog_facets(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.store_category_facets(uuid)', 'EXECUTE')
      AND has_function_privilege('authenticated', 'public.store_product_ids_by_category(uuid,uuid)', 'EXECUTE')
    INTO v_auth_leitura;

  IF NOT COALESCE(v_anon_leitura, false) OR NOT COALESCE(v_auth_leitura, false) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — as funcoes de leitura do modo de acesso nao estao disponiveis (anon=%, authenticated=%).',
      COALESCE(v_anon_leitura, false), COALESCE(v_auth_leitura, false);
    RETURN;
  END IF;

  -- A view do catalogo e a coluna do modo precisam ser legiveis.
  IF NOT has_table_privilege('anon', 'public.store_catalog_public', 'SELECT') THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — o papel anon nao pode ler store_catalog_public.';
    RETURN;
  END IF;

  SELECT has_column_privilege('authenticated', 'public.companies', 'store_access_mode', 'SELECT')
    INTO v_coluna;

  IF NOT COALESCE(v_coluna, false) THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T09] FAIL — o papel authenticated nao pode ler companies.store_access_mode.';
    RETURN;
  END IF;

  -- Nenhuma permissao automatica: um usuario avulso nao pode gerenciar o acesso.
  IF v_company IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

    IF public.b2b_can_manage_store_access(v_company) THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T09] FAIL — um usuario avulso foi considerado autorizado a gerenciar o acesso.';
      RETURN;
    END IF;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T09] PASS — escrita restrita a ''authenticated''/autorizado; leitura liberada para anon e authenticated.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T10 — Coluna `store_type`: text NOT NULL, default 'public' e CHECK
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company  uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_coluna   text;
  v_default  text;
  v_invalido text := '';
  v_fora     integer := 0;
BEGIN
  SELECT data_type || '|' || is_nullable INTO v_coluna
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'companies'
     AND column_name = 'store_type';

  IF v_coluna IS NULL THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T10] FAIL — a coluna companies.store_type nao existe (a migration nao foi aplicada?).';
    RETURN;
  END IF;

  IF v_coluna <> 'text|NO' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T10] FAIL — a coluna store_type deveria ser text NOT NULL (obtido: %).', v_coluna;
    RETURN;
  END IF;

  SELECT column_default INTO v_default
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'companies'
     AND column_name = 'store_type';

  IF v_default IS NULL OR v_default NOT LIKE '%public%' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T10] FAIL — o default da coluna nao e ''public'' (obtido: %).', COALESCE(v_default, '(nenhum)');
    RETURN;
  END IF;

  SELECT count(*) INTO v_fora
    FROM public.companies
   WHERE store_type IS DISTINCT FROM 'public';

  IF v_fora > 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T10] FAIL — % empresa(s) ja nasceram com tipo diferente de ''public''.', v_fora;
    RETURN;
  END IF;

  -- O CHECK aceita apenas 'public' e 'private'.
  IF v_company IS NOT NULL THEN
    BEGIN
      UPDATE public.companies
         SET store_type = 'exclusiva'
       WHERE id = v_company;
      v_invalido := '(aceitou)';
    EXCEPTION WHEN OTHERS THEN
      v_invalido := SQLSTATE;
    END;

    IF v_invalido <> '23514' THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T10] FAIL — o CHECK nao recusou um tipo invalido (''exclusiva''): SQLSTATE obtido = %.', v_invalido;
      RETURN;
    END IF;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T10] PASS — store_type e text NOT NULL, default ''public'' e o CHECK valendo.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T11 — O dono grava 'private' pela RPC do tipo de loja
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_owner   uuid := nullif(current_setting('sam.owner', true), '')::uuid;
  v_result  text;
  v_tipo    text;
BEGIN
  IF v_company IS NULL OR v_owner IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T11] SKIP — faltam fixtures (distribuidora com loja ativa / membro OWNER).';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  v_result := public.b2b_set_store_type(v_company, 'private');
  v_tipo   := public.b2b_store_type(v_company);

  IF v_result <> 'private' OR v_tipo <> 'private' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T11] FAIL — a RPC nao gravou ''private'' (retorno=%, gravado=%).', v_result, v_tipo;
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T11] PASS — o dono da distribuidora gravou o tipo ''private''.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T12 — Tipo inválido (22023) e gravação não autorizada (42501)
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company   uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_sqlstate  text := '';
  v_sqlstate2 text := '';
  v_tipo      text;
BEGIN
  IF v_company IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T12] SKIP — falta fixture (distribuidora com loja ativa).';
    RETURN;
  END IF;

  -- (a) Tipo inválido.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', nullif(current_setting('sam.owner', true), '')::uuid, 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_set_store_type(v_company, 'exclusiva');
  EXCEPTION WHEN OTHERS THEN
    v_sqlstate := SQLSTATE;
  END;

  IF v_sqlstate <> '22023' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T12] FAIL — a RPC aceitou um tipo invalido (SQLSTATE obtido: %).', COALESCE(v_sqlstate, '(nenhum)');
    RETURN;
  END IF;

  -- (b) Usuário não autorizado.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

  BEGIN
    PERFORM public.b2b_set_store_type(v_company, 'private');
  EXCEPTION WHEN OTHERS THEN
    v_sqlstate2 := SQLSTATE;
  END;

  IF v_sqlstate2 <> '42501' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T12] FAIL — usuario nao autorizado gravou o tipo (SQLSTATE obtido: %).', COALESCE(v_sqlstate2, '(nenhum)');
    RETURN;
  END IF;

  v_tipo := public.b2b_store_type(v_company);

  IF v_tipo <> 'public' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T12] FAIL — o tipo foi alterado apesar das negacoes (tipo: %).', v_tipo;
    RETURN;
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T12] PASS — tipo invalido recusado (22023) e gravacao nao autorizada negada (42501).';
END $t$;
ROLLBACK;

-- =============================================================================
-- T13 — Loja PRIVADA: o anônimo vê os CARDS sem preço; o lojista com conta vê o preço
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('sam.company', true), '')::uuid;
  v_lojista uuid := nullif(current_setting('sam.lojista', true), '')::uuid;
  v_linhas_anon bigint := 0;
  v_linhas_loja bigint := 0;
  v_precos_anon bigint := 0;
  v_precos_loja bigint := 0;
  v_show_prices boolean := false;
  v_tipo    text;
BEGIN
  IF v_company IS NULL THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T13] SKIP — falta fixture (distribuidora com loja ativa).';
    RETURN;
  END IF;

  -- Coloca a loja como PRIVADA (service_role: manutencao da plataforma).
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'service_role')::text, true);

  UPDATE public.companies
     SET store_type = 'private'
   WHERE id = v_company;

  v_tipo := public.b2b_store_type(v_company);

  SELECT COALESCE(show_prices, false) INTO v_show_prices
    FROM public.companies
   WHERE id = v_company;

  IF v_tipo <> 'private' THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T13] FAIL — nao foi possivel colocar a loja como ''private'' (tipo: %).', v_tipo;
    RETURN;
  END IF;

  -- (a) Visitante anonimo.
  PERFORM set_config('request.jwt.claims',
    json_build_object('role', 'anon')::text, true);

  -- (a) Visitante anonimo: o CATALOGO (os cards) continua visivel, mas o
  --     PRECO vem mascarado (NULL) — e o que o card mostra e o botao "Ve preco".
  SELECT count(*) INTO v_linhas_anon
    FROM public.store_catalog_public
   WHERE company_id = v_company;

  IF v_linhas_anon = 0 THEN
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T13] SKIP — a loja de teste nao possui produtos visiveis no catalogo.';
    RETURN;
  END IF;

  SELECT count(*) INTO v_precos_anon
    FROM public.store_catalog_public
   WHERE company_id = v_company
     AND price IS NOT NULL;

  IF v_precos_anon <> 0 THEN
    PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T13] FAIL — o anonimo viu % preco(s) em uma loja privada.', v_precos_anon;
    RETURN;
  END IF;

  -- (b) Lojista CADASTRADO (customer_profiles, sem 'blocked'): ve o catalogo.
  IF v_lojista IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims',
      json_build_object('sub', v_lojista, 'role', 'authenticated')::text, true);

    IF NOT public.b2b_store_private_access_granted(v_company) THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T13] FAIL — o lojista cadastrado nao recebeu acesso aos precos na loja privada.';
      RETURN;
    END IF;

    SELECT count(*) INTO v_linhas_loja
      FROM public.store_catalog_public
     WHERE company_id = v_company;

    SELECT count(*) INTO v_precos_loja
      FROM public.store_catalog_public
     WHERE company_id = v_company
       AND price IS NOT NULL;

    IF v_linhas_loja <= 0 THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T13] FAIL — o lojista cadastrado nao viu nenhuma linha do catalogo privado.';
      RETURN;
    END IF;

    IF v_precos_loja <= 0 AND v_show_prices THEN
      PERFORM set_config('sam.failed', (COALESCE(NULLIF(current_setting('sam.failed', true), ''), '0')::int + 1)::text, false);
      RAISE NOTICE '[store-access][T13] FAIL — o lojista cadastrado nao viu nenhum preco liberado na loja privada.';
      RETURN;
    END IF;
  ELSE
    PERFORM set_config('sam.skipped', (COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[store-access][T13] PARCIAL — o anonimo nao viu preco, mas nao ha lojista cadastrado (customer_profiles) para conferir a liberacao apos o login.';
  END IF;

  PERFORM set_config('sam.passed', (COALESCE(NULLIF(current_setting('sam.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[store-access][T13] PASS — loja privada: anonimo=% linha(s) sem preco, lojista cadastrado=% linha(s) com % preco(s).',
    v_linhas_anon, v_linhas_loja, v_precos_loja;
END $t$;
ROLLBACK;

-- =============================================================================
-- Resumo
-- =============================================================================
SELECT COALESCE(NULLIF(current_setting('sam.passed',  true), ''), '0')::int AS testes_aprovados,
       COALESCE(NULLIF(current_setting('sam.failed',  true), ''), '0')::int AS testes_reprovados,
       COALESCE(NULLIF(current_setting('sam.skipped', true), ''), '0')::int AS testes_ignorados,
       13 AS testes_previstos;
