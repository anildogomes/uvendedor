-- Testes do painel "Quem está inserindo imagens" (CRM-Dashboard de produtos).
--
-- REGRA VALIDADA: o painel contabiliza apenas a PRIMEIRA imagem de cada
-- produto. Trocar a imagem de um produto que JÁ tinha imagem não é inserção
-- de imagem e não aparece na contagem.
--
-- O que é testado:
--   T01 — primeira imagem conta; a troca de imagem do mesmo produto não conta;
--   T02 — produto que só teve troca de imagem não aparece;
--   T03 — envios antigos (sem a marca `had_previous_image`) contam só o
--         primeiro envio de cada produto;
--   T04 — a troca de imagem feita por outro usuário continua atribuída a quem
--         inseriu a primeira imagem;
--   T05 — o papel `authenticated` pode executar a RPC (e `anon`, não).
--
-- SEGURANÇA DO TESTE
--   * Cada teste roda em `BEGIN; ... ROLLBACK;` — nada é gravado no banco.
--   * As linhas de `audit_log` usadas no cenário são criadas dentro da
--     transação do teste, com `entity_id` aleatório (a RPC não faz join com
--     `products`), e desaparecem no `ROLLBACK`.
--   * Nenhum registro existente é apagado ou alterado.
--   * O papel do lojista/vendedor é simulado com `request.jwt.claims`
--     (mesmo mecanismo do PostgREST), para que `auth.uid()` resolva o ator.
--   * Os contadores usam parâmetros customizados (GUCs) em vez de sequências no
--     esquema temporário: no PostgreSQL 15+ o schema `pg_temp` concede `USAGE`
--     somente ao dono da sessão. Os GUCs não dependem de ACL.
--
-- COMO RODAR
--   SQL Editor → New query → cole o arquivo INTEIRO → Run
--   (não envolver o arquivo inteiro em BEGIN/COMMIT).

-- =============================================================================
-- Seção 0 — Contadores
-- =============================================================================
SELECT set_config('imgu.passed',  '0', false),
       set_config('imgu.failed',  '0', false),
       set_config('imgu.skipped', '0', false);

-- =============================================================================
-- Fixtures — empresa com membro ativo (para `is_member_of`)
-- =============================================================================
DO $f$
DECLARE
  v_company uuid;
  v_user    uuid;
BEGIN
  SELECT m.company_id, m.user_id
    INTO v_company, v_user
    FROM public.memberships m
   WHERE m.status = 'ACTIVE'
     AND m.user_id IS NOT NULL
   ORDER BY m.company_id
   LIMIT 1;

  IF v_company IS NULL OR v_user IS NULL THEN
    RAISE NOTICE '[imagem][fixtures] SKIP — nenhuma empresa com membro ativo foi encontrada.';
    RETURN;
  END IF;

  PERFORM set_config('imgu.company', v_company::text, false);
  PERFORM set_config('imgu.user',    v_user::text,    false);

  RAISE NOTICE '[imagem][fixtures] empresa % / usuário %', v_company, v_user;
END $f$;

-- =============================================================================
-- T01 — Primeira imagem conta; troca de imagem do mesmo produto não conta
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('imgu.company', true), '')::uuid;
  v_user    uuid := nullif(current_setting('imgu.user', true), '')::uuid;
  v_entity  uuid := gen_random_uuid();
  v_t1      timestamptz := now() - interval '2 hours';
  v_t2      timestamptz := now() - interval '1 hour';
  v_total   integer;
  v_count   integer;
  v_quando  timestamptz;
BEGIN
  IF v_company IS NULL OR v_user IS NULL THEN
    PERFORM set_config('imgu.skipped', (COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T01] SKIP — faltam fixtures (empresa com membro ativo).';
    RETURN;
  END IF;

  -- Simula: primeira imagem (produto estava sem imagem) + troca de imagem.
  INSERT INTO public.audit_log
    (company_id, user_id, user_name, action, entity_type, entity_id, metadata, created_at)
  VALUES
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity,
     '{"had_previous_image": false}'::jsonb, v_t1),
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity,
     '{"had_previous_image": true}'::jsonb, v_t2);

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  SELECT count(*) INTO v_total
    FROM public.company_image_uploads(v_company, now() - interval '1 day', now() + interval '1 day');

  SELECT count(*), min(created_at) INTO v_count, v_quando
    FROM public.company_image_uploads(v_company, now() - interval '1 day', now() + interval '1 day')
   WHERE entity_id = v_entity;

  IF v_count <> 1 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T01] FAIL — o produto apareceu % vez(es) (esperado 1).', v_count;
    RETURN;
  END IF;

  IF v_quando IS DISTINCT FROM v_t1 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T01] FAIL — o painel contou a troca de imagem (%), e não a primeira (%).', v_quando, v_t1;
    RETURN;
  END IF;

  PERFORM set_config('imgu.passed', (COALESCE(NULLIF(current_setting('imgu.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[imagem][T01] PASS — só a primeira imagem do produto foi contabilizada (linhas no período: %).', v_total;
END $t$;
ROLLBACK;

-- =============================================================================
-- T02 — Produto que só teve troca de imagem não aparece
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('imgu.company', true), '')::uuid;
  v_user    uuid := nullif(current_setting('imgu.user', true), '')::uuid;
  v_entity  uuid := gen_random_uuid();
  v_count   integer;
BEGIN
  IF v_company IS NULL OR v_user IS NULL THEN
    PERFORM set_config('imgu.skipped', (COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T02] SKIP — faltam fixtures (empresa com membro ativo).';
    RETURN;
  END IF;

  -- Produto que JÁ tinha imagem: o envio é troca, não inserção.
  INSERT INTO public.audit_log
    (company_id, user_id, user_name, action, entity_type, entity_id, metadata, created_at)
  VALUES
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity,
     '{"had_previous_image": true}'::jsonb, now() - interval '1 hour');

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  SELECT count(*) INTO v_count
    FROM public.company_image_uploads(v_company, now() - interval '1 day', now() + interval '1 day')
   WHERE entity_id = v_entity;

  IF v_count <> 0 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T02] FAIL — a troca de imagem foi contabilizada (% linha(s)).', v_count;
    RETURN;
  END IF;

  PERFORM set_config('imgu.passed', (COALESCE(NULLIF(current_setting('imgu.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[imagem][T02] PASS — produto que já tinha imagem não apareceu no painel.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T03 — Envios antigos (sem a marca) contam apenas o primeiro envio
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('imgu.company', true), '')::uuid;
  v_user    uuid := nullif(current_setting('imgu.user', true), '')::uuid;
  v_entity  uuid := gen_random_uuid();
  v_t1      timestamptz := now() - interval '3 hours';
  v_t2      timestamptz := now() - interval '2 hours';
  v_count   integer;
  v_quando  timestamptz;
BEGIN
  IF v_company IS NULL OR v_user IS NULL THEN
    PERFORM set_config('imgu.skipped', (COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T03] SKIP — faltam fixtures (empresa com membro ativo).';
    RETURN;
  END IF;

  -- Sem a marca `had_previous_image` (registros anteriores à mudança): vale o
  -- envio mais antigo do produto.
  INSERT INTO public.audit_log
    (company_id, user_id, user_name, action, entity_type, entity_id, metadata, created_at)
  VALUES
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity, '{}'::jsonb, v_t1),
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity, '{}'::jsonb, v_t2);

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  SELECT count(*), min(created_at) INTO v_count, v_quando
    FROM public.company_image_uploads(v_company, now() - interval '1 day', now() + interval '1 day')
   WHERE entity_id = v_entity;

  IF v_count <> 1 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T03] FAIL — o produto apareceu % vez(es) (esperado 1).', v_count;
    RETURN;
  END IF;

  IF v_quando IS DISTINCT FROM v_t1 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T03] FAIL — foi contabilizado o envio de % (esperado o primeiro, %).', v_quando, v_t1;
    RETURN;
  END IF;

  PERFORM set_config('imgu.passed', (COALESCE(NULLIF(current_setting('imgu.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[imagem][T03] PASS — envios antigos: apenas o primeiro envio do produto foi contabilizado.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T04 — Troca por outro usuário continua atribuída a quem inseriu a 1ª imagem
-- =============================================================================
BEGIN;
DO $t$
DECLARE
  v_company uuid := nullif(current_setting('imgu.company', true), '')::uuid;
  v_user    uuid := nullif(current_setting('imgu.user', true), '')::uuid;
  v_outro   uuid;
  v_entity  uuid := gen_random_uuid();
  v_quem    uuid;
  v_count   integer;
BEGIN
  IF v_company IS NULL OR v_user IS NULL THEN
    PERFORM set_config('imgu.skipped', (COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T04] SKIP — faltam fixtures (empresa com membro ativo).';
    RETURN;
  END IF;

  SELECT m.user_id INTO v_outro
    FROM public.memberships m
   WHERE m.company_id = v_company
     AND m.status = 'ACTIVE'
     AND m.user_id IS NOT NULL
     AND m.user_id <> v_user
   LIMIT 1;

  IF v_outro IS NULL THEN
    PERFORM set_config('imgu.skipped', (COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T04] SKIP — a empresa não tem um segundo membro ativo.';
    RETURN;
  END IF;

  INSERT INTO public.audit_log
    (company_id, user_id, user_name, action, entity_type, entity_id, metadata, created_at)
  VALUES
    (v_company, v_user, 'Tester', 'product.image.upload', 'product', v_entity,
     '{"had_previous_image": false}'::jsonb, now() - interval '2 hours'),
    (v_company, v_outro, 'Outro', 'product.image.upload', 'product', v_entity,
     '{"had_previous_image": true}'::jsonb, now() - interval '1 hour');

  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_user::text, true);

  SELECT count(*), min(user_id) INTO v_count, v_quem
    FROM public.company_image_uploads(v_company, now() - interval '1 day', now() + interval '1 day')
   WHERE entity_id = v_entity;

  IF v_count <> 1 THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T04] FAIL — o produto apareceu % vez(es) (esperado 1).', v_count;
    RETURN;
  END IF;

  IF v_quem IS DISTINCT FROM v_user THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T04] FAIL — a troca de imagem foi atribuída a % (esperado quem inseriu a primeira: %).', v_quem, v_user;
    RETURN;
  END IF;

  PERFORM set_config('imgu.passed', (COALESCE(NULLIF(current_setting('imgu.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[imagem][T04] PASS — a troca de imagem por outro usuário não alterou a atribuição.';
END $t$;
ROLLBACK;

-- =============================================================================
-- T05 — Permissões da RPC
-- =============================================================================
DO $t$
DECLARE
  v_ok boolean;
  v_anon boolean;
BEGIN
  SELECT has_function_privilege('authenticated',
           'public.company_image_uploads(uuid,timestamptz,timestamptz)', 'EXECUTE')
    INTO v_ok;
  SELECT has_function_privilege('anon',
           'public.company_image_uploads(uuid,timestamptz,timestamptz)', 'EXECUTE')
    INTO v_anon;

  IF NOT COALESCE(v_ok, false) THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T05] FAIL — o papel authenticated não pode executar company_image_uploads.';
    RETURN;
  END IF;

  IF COALESCE(v_anon, false) THEN
    PERFORM set_config('imgu.failed', (COALESCE(NULLIF(current_setting('imgu.failed', true), ''), '0')::int + 1)::text, false);
    RAISE NOTICE '[imagem][T05] FAIL — o papel anon pode executar company_image_uploads.';
    RETURN;
  END IF;

  PERFORM set_config('imgu.passed', (COALESCE(NULLIF(current_setting('imgu.passed', true), ''), '0')::int + 1)::text, false);
  RAISE NOTICE '[imagem][T05] PASS — execução permitida para authenticated e negada para anon.';
END $t$;

-- =============================================================================
-- Resumo
-- =============================================================================
SELECT COALESCE(NULLIF(current_setting('imgu.passed',  true), ''), '0')::int AS testes_aprovados,
       COALESCE(NULLIF(current_setting('imgu.failed',  true), ''), '0')::int AS testes_reprovados,
       COALESCE(NULLIF(current_setting('imgu.skipped', true), ''), '0')::int AS testes_ignorados,
       5 AS testes_previstos;
