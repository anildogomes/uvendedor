-- -------------------------------------------------------------
-- Catalogo da loja virtual com MASCARA DE PRECO (paginado)
--
-- Complementa `20261209120000_loja_acessos_visibilidade_precos.sql`:
--  - `obter_produtos_loja_pagina`   -> catalogo paginado com busca/filtros
--  - `obter_produtos_loja_por_ids`  -> produtos das secoes (destaques)
--  - `loja_meu_acesso`              -> status do pedido do visitante
--  - `loja_visibilidade_precos`     -> modo de visibilidade (anon-safe)
--  - `loja_preco_visivel`           -> regra unica de preco (tolerante)
--  - `loja_catalogo_acesso`         -> gate de acesso ao catalogo
--
-- Regra central: o preco NUNCA chega ao navegador sem autorizacao.
-- Quando a loja e privada (visibilidade_precos = 'privada') e o visitante
-- nao tem acesso 'aprovado' em `acessos_loja`, o preco vem NULL.
--
-- As funcoes deste arquivo sao AUTOCONTIDAS (nao dependem da migration
-- anterior): se `acessos_loja`, `memberships`, `profiles` ou as colunas
-- novas ainda nao existirem no banco, elas degradam com seguranca
-- (preco mascarado / catalogo liberado), sem quebrar a loja virtual.
-- -------------------------------------------------------------

-- -------------------------------------------------------------
-- 1) Gate de acesso ao CATALOGO
--    Respeita o modo de acesso da loja ('public' x 'approval').
--    Tolerante: se a migration de modo de acesso nao estiver aplicada,
--    o catalogo fica liberado (comportamento anterior).
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_catalogo_acesso(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ok boolean := true;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  IF to_regprocedure('public.b2b_store_access_granted(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT public.b2b_store_access_granted($1)' INTO v_ok USING p_empresa_id;
    v_ok := COALESCE(v_ok, false);
  END IF;

  RETURN v_ok;
END $$;

COMMENT ON FUNCTION public.loja_catalogo_acesso(uuid) IS
  'Verifica se o visitante pode ver o catalogo da loja (respeita o modo de acesso da distribuidora).';

REVOKE ALL ON FUNCTION public.loja_catalogo_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_catalogo_acesso(uuid) TO anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 2) Preco visivel para o visitante (regra unica da loja)
--    - modo 'privada' -> somente quem tem acesso APROVADO (acessos_loja)
--    - modo 'publica' -> preco publico (respeitando `show_prices`) e a
--      compatibilidade da loja privada legada (`store_type = 'private'`),
--      que libera o preco para o lojista com acesso concedido.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_preco_visivel(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis    text;
  v_show   boolean;
  v_tipo   text;
  v_acesso boolean := false;
  v_legacy boolean := false;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  -- Colunas da loja (tolerante: `visibilidade_precos` e `store_type` podem
  -- nao existir se as migrations ainda nao foram aplicadas).
  v_vis := NULL;
  v_show := true;
  v_tipo := NULL;
  BEGIN
    EXECUTE $q$
      SELECT c.visibilidade_precos, c.show_prices, c.store_type
        FROM public.companies c
       WHERE c.id = $1
    $q$ INTO v_vis, v_show, v_tipo USING p_empresa_id;
  EXCEPTION WHEN undefined_column THEN
    BEGIN
      EXECUTE 'SELECT c.show_prices, c.store_type FROM public.companies c WHERE c.id = $1'
        INTO v_show, v_tipo USING p_empresa_id;
    EXCEPTION WHEN undefined_column OR undefined_table THEN
      v_show := true;
      v_tipo := NULL;
    END;
  END;

  -- Acesso APROVADO no novo modelo (`acessos_loja`).
  BEGIN
    EXECUTE $q$
      SELECT COALESCE(auth.role(), 'service_role') = 'service_role'
          OR EXISTS (
               SELECT 1
                 FROM public.acessos_loja a
                WHERE a.empresa_id = $1
                  AND a.status = 'aprovado'
                  AND a.user_id = auth.uid()
             )
    $q$ INTO v_acesso USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_acesso := false;
  END;
  v_acesso := COALESCE(v_acesso, false);

  -- Loja com precos privados: so o acesso aprovado enxerga o valor.
  IF COALESCE(v_vis, 'publica') = 'privada' THEN
    RETURN v_acesso;
  END IF;

  -- Loja publica: o preco e publicado quando `show_prices` esta ativo.
  IF NOT COALESCE(v_show, true) THEN
    RETURN v_acesso;
  END IF;

  -- Loja privada legada (`store_type = 'private'`): o preco so aparece para
  -- quem tem acesso liberado (mesma regra da view `store_catalog_public`).
  IF LOWER(COALESCE(v_tipo, 'public')) IN ('private', 'privada') THEN
    IF to_regprocedure('public.b2b_store_private_access_granted(uuid)') IS NOT NULL THEN
      EXECUTE 'SELECT public.b2b_store_private_access_granted($1)' INTO v_legacy USING p_empresa_id;
      v_legacy := COALESCE(v_legacy, false);
    END IF;
    RETURN v_legacy OR v_acesso;
  END IF;

  RETURN true;
END $$;

COMMENT ON FUNCTION public.loja_preco_visivel(uuid) IS
  'Informa se o preco da loja pode ser exibido para o visitante atual (mascara de preco no banco).';

REVOKE ALL ON FUNCTION public.loja_preco_visivel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_preco_visivel(uuid) TO anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 3) Modo de visibilidade de precos (leitura segura para o anon)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_visibilidade_precos(p_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vis text;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN 'publica';
  END IF;

  -- Leitura dinamica: tolera a coluna ainda nao existir (migration base
  -- nao aplicada) sem quebrar a loja virtual.
  BEGIN
    EXECUTE $q$
      SELECT COALESCE(visibilidade_precos, 'publica')
        FROM public.companies
       WHERE id = $1
    $q$ INTO v_vis USING p_empresa_id;
  EXCEPTION WHEN undefined_column THEN
    v_vis := 'publica';
  END;

  RETURN CASE WHEN v_vis = 'privada' THEN 'privada' ELSE 'publica' END;
END $$;

COMMENT ON FUNCTION public.loja_visibilidade_precos(uuid) IS
  'Retorna ''publica'' ou ''privada'': modo de exibicao de precos da loja virtual.';

REVOKE ALL ON FUNCTION public.loja_visibilidade_precos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_visibilidade_precos(uuid) TO anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 4) Status do acesso do visitante nesta loja
--    NULL = sem pedido; caso contrario 'pendente' | 'aprovado' |
--    'recusado' | 'bloqueado'.
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_meu_acesso(p_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  IF p_empresa_id IS NULL OR auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  BEGIN
    EXECUTE $q$
      SELECT a.status
        FROM public.acessos_loja a
       WHERE a.empresa_id = $1
         AND a.user_id = auth.uid()
       ORDER BY a.criado_em DESC
       LIMIT 1
    $q$ INTO v_status USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_status := NULL;
  END;

  RETURN v_status;
END $$;

COMMENT ON FUNCTION public.loja_meu_acesso(uuid) IS
  'Status do pedido de acesso do usuario autenticado na loja (''pendente'', ''aprovado'', ''recusado'', ''bloqueado'' ou NULL).';

REVOKE ALL ON FUNCTION public.loja_meu_acesso(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_meu_acesso(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 5) Catalogo paginado (com busca, filtro de marca/categoria e ordem)
-- -------------------------------------------------------------
DROP FUNCTION IF EXISTS public.obter_produtos_loja_pagina(uuid, text, text, text, uuid[], text, integer, integer);
DROP FUNCTION IF EXISTS public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, integer, integer);

CREATE OR REPLACE FUNCTION public.obter_produtos_loja_pagina(
  p_empresa_id   uuid,
  p_busca        text DEFAULT NULL,
  p_marca        text DEFAULT NULL,
  p_categoria    text DEFAULT NULL,
  p_categoria_id uuid DEFAULT NULL,
  p_ids          uuid[] DEFAULT NULL,
  p_ordem        text DEFAULT 'sku_asc',
  p_somente_estoque boolean DEFAULT true,
  p_limite       integer DEFAULT 60,
  p_offset       integer DEFAULT 0
)
RETURNS TABLE (
  id                  uuid,
  company_id          uuid,
  name                text,
  brand               text,
  category            text,
  description         text,
  sku                 text,
  stock               numeric,
  price               numeric,
  image_url           text,
  image_thumbnail_url text,
  total_count         bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mostrar_preco boolean;
  v_bloqueada     boolean;
  v_store_on      boolean;
  v_membro        boolean;
  v_admin         boolean;
  v_tokens        text[];
  v_clausula_cat  text;
  v_sql           text;
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(c.access_blocked, false), COALESCE(c.store_enabled, true)
    INTO v_bloqueada, v_store_on
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  -- Catalogo bloqueado (loja com acesso apenas para lojistas autorizados):
  -- o visitante so enxerga os produtos quando a distribuidora libera o
  -- catalogo (mesma regra da view `store_catalog_public`).
  IF NOT public.loja_catalogo_acesso(p_empresa_id) THEN
    RETURN;
  END IF;

  v_mostrar_preco := public.loja_preco_visivel(p_empresa_id);

  -- Equipe da distribuidora e admin do SaaS (tolerante a tabelas ausentes).
  v_membro := false;
  BEGIN
    IF to_regclass('public.memberships') IS NOT NULL THEN
      EXECUTE $q$
        SELECT EXISTS (
          SELECT 1
            FROM public.memberships m
           WHERE m.company_id = $1
             AND m.user_id = auth.uid()
             AND m.status::text = 'ACTIVE'
        )
      $q$ INTO v_membro USING p_empresa_id;
    END IF;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_membro := false;
  END;
  v_membro := COALESCE(v_membro, false);

  v_admin := false;
  BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
      EXECUTE $q$
        SELECT EXISTS (
          SELECT 1
            FROM public.profiles p
           WHERE p.id = auth.uid()
             AND p.role::text = 'admin'
        )
      $q$ INTO v_admin;
    END IF;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_admin := false;
  END;
  v_admin := COALESCE(v_admin, false);

  -- Tokens da busca: todos precisam casar em algum campo do produto.
  v_tokens := NULL;
  IF p_busca IS NOT NULL AND length(trim(p_busca)) > 0 THEN
    SELECT array_agg(t) INTO v_tokens
      FROM (
        SELECT DISTINCT btrim(tok) AS t
          FROM unnest(string_to_array(trim(p_busca), ' ')) AS tok
         WHERE btrim(tok) <> ''
      ) s;
  END IF;

  -- Filtro por categoria hierarquica do CRM (inclui as subcategorias).
  -- A clausula so entra no SQL quando as tabelas existem no banco.
  v_clausula_cat := '';
  IF p_categoria_id IS NOT NULL
     AND to_regclass('public.product_categories') IS NOT NULL
     AND to_regclass('public.product_category_assignments') IS NOT NULL THEN
    v_clausula_cat := $q$
       AND EXISTS (
             SELECT 1
               FROM public.product_category_assignments a
              WHERE a.product_id = p.id
                AND a.company_id = $1
                AND a.category_id IN (
                      WITH RECURSIVE subtree AS (
                        SELECT c.id
                          FROM public.product_categories c
                         WHERE c.company_id = $1
                           AND c.id = $6::uuid
                           AND c.is_active = true
                        UNION ALL
                        SELECT child.id
                          FROM public.product_categories child
                          JOIN subtree parent ON child.parent_id = parent.id
                         WHERE child.company_id = $1
                           AND child.is_active = true
                      )
                      SELECT id FROM subtree
                    )
          )
    $q$;
  END IF;

  v_sql := $q$
    SELECT p.id,
           p.company_id,
           p.name,
           p.brand,
           p.category,
           p.description,
           p.sku,
           p.stock::numeric,
           CASE WHEN $2 THEN p.price::numeric ELSE NULL END,
           p.image_url,
           p.image_thumbnail_url,
           count(*) OVER ()::bigint
      FROM public.products p
     WHERE p.company_id = $1
       AND p.hidden = false
       AND (NOT $9::boolean OR COALESCE(p.stock, 0) > 0)
       AND ($3::uuid[] IS NULL OR p.id = ANY($3::uuid[]))
       AND ($4::text IS NULL OR p.brand = $4)
       AND ($5::text IS NULL OR p.category = $5)
       AND ($12::boolean IS NOT TRUE OR $13::boolean)
       AND (
         $7::text[] IS NULL
         OR EXISTS (
              SELECT 1
                FROM unnest($7::text[]) AS t
               WHERE p.name ILIKE '%' || t || '%'
                  OR COALESCE(p.brand, '') ILIKE '%' || t || '%'
                  OR COALESCE(p.sku, '') ILIKE '%' || t || '%'
                  OR COALESCE(p.category, '') ILIKE '%' || t || '%'
                  OR COALESCE(p.description, '') ILIKE '%' || t || '%'
            )
       )
  $q$ || v_clausula_cat || $q$
     ORDER BY
       CASE WHEN $8 = 'sku_asc'    THEN p.sku END ASC NULLS LAST,
       CASE WHEN $8 = 'sku_desc'   THEN p.sku END DESC NULLS LAST,
       CASE WHEN $8 = 'name_asc'   THEN p.name END ASC,
       CASE WHEN $8 = 'name_desc'  THEN p.name END DESC,
       CASE WHEN $8 = 'brand_asc'  THEN p.brand END ASC NULLS LAST,
       CASE WHEN $8 = 'brand_desc' THEN p.brand END DESC NULLS LAST,
       CASE WHEN $8 = 'price_asc'  AND $2 THEN p.price END ASC NULLS LAST,
       CASE WHEN $8 = 'price_desc' AND $2 THEN p.price END DESC NULLS LAST,
       p.sku ASC NULLS LAST,
       p.id
     LIMIT $10 OFFSET $11
  $q$;

  RETURN QUERY EXECUTE v_sql
    USING p_empresa_id,
          v_mostrar_preco,
          p_ids,
          p_marca,
          p_categoria,
          p_categoria_id,
          v_tokens,
          COALESCE(p_ordem, 'sku_asc'),
          COALESCE(p_somente_estoque, true),
          GREATEST(1, LEAST(COALESCE(p_limite, 60), 200)),
          GREATEST(0, COALESCE(p_offset, 0)),
          v_bloqueada,
          (v_membro OR v_admin);
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) IS
  'Catalogo paginado da loja virtual com mascara de preco (preco NULL quando privado e sem acesso aprovado).';

-- A vitrine e publica: o visitante anonimo tambem pode listar o catalogo.
-- A mascara de preco e aplicada no proprio banco (preco NULL sem acesso).
REVOKE ALL ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) TO anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 6) Produtos das secoes/destaques (ids informados), mascarados
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.obter_produtos_loja_por_ids(
  p_empresa_id uuid,
  p_ids        uuid[]
)
RETURNS TABLE (
  id                  uuid,
  company_id          uuid,
  name                text,
  brand               text,
  category            text,
  description         text,
  sku                 text,
  stock               numeric,
  price               numeric,
  image_url           text,
  image_thumbnail_url text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mostrar_preco boolean;
  v_bloqueada     boolean;
  v_membro        boolean;
  v_admin         boolean;
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(c.access_blocked, false) INTO v_bloqueada
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  -- Catalogo bloqueado (modo de acesso 'approval').
  IF NOT public.loja_catalogo_acesso(p_empresa_id) THEN
    RETURN;
  END IF;

  v_mostrar_preco := public.loja_preco_visivel(p_empresa_id);

  v_membro := false;
  BEGIN
    IF to_regclass('public.memberships') IS NOT NULL THEN
      EXECUTE $q$
        SELECT EXISTS (
          SELECT 1
            FROM public.memberships m
           WHERE m.company_id = $1
             AND m.user_id = auth.uid()
             AND m.status::text = 'ACTIVE'
        )
      $q$ INTO v_membro USING p_empresa_id;
    END IF;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_membro := false;
  END;
  v_membro := COALESCE(v_membro, false);

  v_admin := false;
  BEGIN
    IF to_regclass('public.profiles') IS NOT NULL THEN
      EXECUTE $q$
        SELECT EXISTS (
          SELECT 1
            FROM public.profiles p
           WHERE p.id = auth.uid()
             AND p.role::text = 'admin'
        )
      $q$ INTO v_admin;
    END IF;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    v_admin := false;
  END;
  v_admin := COALESCE(v_admin, false);

  RETURN QUERY
  SELECT p.id,
         p.company_id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock::numeric,
         CASE WHEN v_mostrar_preco THEN p.price::numeric ELSE NULL END,
         p.image_url,
         p.image_thumbnail_url
    FROM public.products p
   WHERE p.company_id = p_empresa_id
     AND p.hidden = false
     AND COALESCE(p.stock, 0) > 0
     AND (p_ids IS NULL OR p.id = ANY(p_ids))
     AND (
       NOT v_bloqueada
       OR v_membro
       OR v_admin
     )
   ORDER BY p.sku NULLS LAST, p.name;
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) IS
  'Produtos das secoes/destaques da loja virtual, com mascara de preco.';

REVOKE ALL ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) TO anon, authenticated, service_role;
