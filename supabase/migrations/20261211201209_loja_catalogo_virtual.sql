-- 0) Colunas de configuracao da loja (idempotente) ---------------------------
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS visibilidade_precos text NOT NULL DEFAULT 'publica';

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS store_show_stock boolean NOT NULL DEFAULT true;

ALTER TABLE public.companies
  ALTER COLUMN store_show_stock SET DEFAULT true;

-- 1) Helpers -----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.loja_precos_publicos(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_show boolean;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE(c.show_prices, false) INTO v_show
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT COALESCE(v_show, false) THEN
    RETURN false;
  END IF;

  IF public.loja_visibilidade_precos(p_empresa_id) = 'privada' THEN
    RETURN public.loja_acesso_aprovado(p_empresa_id);
  END IF;

  RETURN true;
END $$;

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

  SELECT COALESCE(c.visibilidade_precos, 'publica') INTO v_vis
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF v_vis IS NULL THEN
    RETURN 'publica';
  END IF;

  RETURN CASE WHEN lower(btrim(v_vis)) = 'privada' THEN 'privada' ELSE 'publica' END;
END $$;

CREATE OR REPLACE FUNCTION public.loja_get_visibilidade_precos(p_empresa_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.loja_visibilidade_precos(p_empresa_id);
$$;

CREATE OR REPLACE FUNCTION public.loja_set_visibilidade_precos(
  p_empresa_id uuid,
  p_visibilidade text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_gestor boolean := false;
  v_vis    text;
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  v_vis := CASE
    WHEN lower(btrim(COALESCE(p_visibilidade, ''))) = 'privada' THEN 'privada'
    ELSE 'publica'
  END;

  SELECT EXISTS (
    SELECT 1
      FROM public.memberships m
     WHERE m.company_id = p_empresa_id
       AND m.user_id = auth.uid()
       AND m.status::text = 'ACTIVE'
       AND (m.role::text = 'OWNER' OR COALESCE(m.is_manager, false))
  ) INTO v_gestor;

  IF NOT v_gestor THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid() AND p.role::text = 'admin'
    ) INTO v_gestor;
  END IF;

  IF NOT v_gestor THEN
    RAISE EXCEPTION 'Sem permissao para alterar a visibilidade de precos.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET visibilidade_precos = v_vis
   WHERE id = p_empresa_id;

  RETURN v_vis;
END $$;

CREATE OR REPLACE FUNCTION public.loja_acesso_aprovado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ok boolean := false;
BEGIN
  IF p_empresa_id IS NULL OR auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.acessos_loja a
     WHERE a.empresa_id = p_empresa_id
       AND a.user_id = auth.uid()
       AND a.status = 'aprovado'
  ) INTO v_ok;

  IF COALESCE(v_ok, false) THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.memberships m
     WHERE m.company_id = p_empresa_id
       AND m.user_id = auth.uid()
       AND m.status::text = 'ACTIVE'
  ) INTO v_ok;

  IF COALESCE(v_ok, false) THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid() AND p.role::text = 'admin'
  ) INTO v_ok;

  RETURN COALESCE(v_ok, false);
END $$;

CREATE OR REPLACE FUNCTION public.loja_catalogo_acesso(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled boolean;
  v_bloqueada boolean;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE(c.store_enabled, true), COALESCE(c.access_blocked, false)
    INTO v_enabled, v_bloqueada
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF COALESCE(v_bloqueada, false) THEN
    RETURN false;
  END IF;

  RETURN COALESCE(v_enabled, true);
END $$;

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

  SELECT a.status INTO v_status
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.user_id = auth.uid()
   LIMIT 1;

  RETURN v_status;
END $$;

-- 2) Catalogo publico (fallback e leitura direta da vitrine) -----------------
CREATE OR REPLACE VIEW public.store_catalog_public WITH (security_invoker = true) AS
SELECT p.id,
       p.company_id,
       p.name,
       p.brand,
       p.category,
       p.description,
       p.sku,
       p.stock,
       CASE
         WHEN public.loja_precos_publicos(p.company_id) THEN p.price
         ELSE NULL
       END AS price,
       p.image_url,
       p.image_thumbnail_url
  FROM public.products p
  JOIN public.companies c ON c.id = p.company_id
 WHERE p.hidden = false
   AND COALESCE(c.store_enabled, true) = true
   AND COALESCE(c.access_blocked, false) = false
   AND NOT EXISTS (
         SELECT 1
           FROM public.brand_logos b
          WHERE b.company_id = p.company_id
            AND b.hidden_from_store = true
            AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
       );

COMMENT ON VIEW public.store_catalog_public IS
  'Catalogo publico por loja: preco mascarado (NULL) quando a loja nao publica precos ou quando a visibilidade e''privada'' e o visitante nao tem acesso aprovado. Marcas ocultas da loja nao aparecem.';

GRANT SELECT ON public.store_catalog_public TO anon, authenticated;
GRANT ALL ON public.store_catalog_public TO service_role;

-- 3) Catalogo paginado ------------------------------------------------------
CREATE OR REPLACE FUNCTION public.obter_produtos_loja_pagina(
  p_empresa_id   uuid,
  p_busca        text    DEFAULT NULL,
  p_marca        text    DEFAULT NULL,
  p_categoria    text    DEFAULT NULL,
  p_categoria_id uuid    DEFAULT NULL,
  p_ids          uuid[]  DEFAULT NULL,
  p_ordem        text    DEFAULT 'sku_asc',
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
  v_preco    boolean;
  v_limite   integer;
  v_offset   integer;
  v_tokens   text[];
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_catalogo_acesso(p_empresa_id) THEN
    RETURN;
  END IF;

  v_preco  := public.loja_precos_publicos(p_empresa_id);
  v_limite := GREATEST(1, LEAST(COALESCE(p_limite, 60), 200));
  v_offset := GREATEST(0, COALESCE(p_offset, 0));

  v_tokens := NULL;
  IF p_busca IS NOT NULL AND length(trim(p_busca)) > 0 THEN
    SELECT array_agg(DISTINCT btrim(tok)) INTO v_tokens
      FROM (
        SELECT DISTINCT btrim(tok) AS tok
          FROM unnest(string_to_array(trim(p_busca), ' ')) AS tok
         WHERE btrim(tok) <> ''
      ) s;
  END IF;

  RETURN QUERY
  SELECT p.id,
         p.company_id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock::numeric,
         CASE WHEN v_preco THEN p.price::numeric ELSE NULL END,
         p.image_url,
         p.image_thumbnail_url,
         count(*) OVER ()::bigint
    FROM public.products p
   WHERE p.company_id = p_empresa_id
     AND p.hidden = false
     AND NOT EXISTS (
           SELECT 1
             FROM public.brand_logos b
            WHERE b.company_id = p.company_id
              AND b.hidden_from_store = true
              AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
          )
     AND (NOT COALESCE(p_somente_estoque, true) OR COALESCE(p.stock, 0) > 0)
     AND (p_ids IS NULL OR p.id = ANY(p_ids))
     AND (p_marca IS NULL OR p.brand = p_marca)
     AND (p_categoria IS NULL OR p.category = p_categoria)
     AND (
       p_categoria_id IS NULL
       OR EXISTS (
            WITH RECURSIVE subtree AS (
              SELECT c.id
                FROM public.product_categories c
               WHERE c.company_id = p_empresa_id
                 AND c.id = p_categoria_id
                 AND c.is_active = true
              UNION ALL
              SELECT child.id
                FROM public.product_categories child
                JOIN subtree parent ON child.parent_id = parent.id
               WHERE child.company_id = p_empresa_id
                 AND child.is_active = true
            )
            SELECT 1
              FROM subtree t
              JOIN public.product_category_assignments a
                ON a.category_id = t.id
               AND a.product_id = p.id
               AND a.company_id = p_empresa_id
          )
     )
     AND (
       v_tokens IS NULL
       OR EXISTS (
            SELECT 1
              FROM unnest(v_tokens) AS tok
             WHERE p.name ILIKE '%' || tok || '%'
                OR COALESCE(p.brand, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.sku, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.category, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
          )
     )
   ORDER BY
     CASE WHEN p_ordem = 'name_asc'   THEN p.name  END ASC,
     CASE WHEN p_ordem = 'name_desc'  THEN p.name  END DESC,
     CASE WHEN p_ordem = 'brand_asc'  THEN p.brand END ASC NULLS LAST,
     CASE WHEN p_ordem = 'brand_desc' THEN p.brand END DESC NULLS LAST,
     CASE WHEN p_ordem = 'price_asc'  AND v_preco THEN p.price END ASC NULLS LAST,
     CASE WHEN p_ordem = 'price_desc' AND v_preco THEN p.price END DESC NULLS LAST,
     CASE WHEN p_ordem = 'sku_desc'   THEN p.sku   END DESC NULLS LAST,
     p.sku ASC NULLS LAST,
     p.id
   LIMIT v_limite OFFSET v_offset;
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) IS
  'Catalogo paginado da loja virtual com mascara de preco. Lista TODOS os produtos publicados da empresa.';

REVOKE ALL ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) TO anon, authenticated, service_role;

-- 4) Produtos das secoes/destaques -------------------------------------------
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
  v_preco boolean;
BEGIN
  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Empresa invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_catalogo_acesso(p_empresa_id) THEN
    RETURN;
  END IF;

  v_preco := public.loja_precos_publicos(p_empresa_id);

  RETURN QUERY
  SELECT p.id,
         p.company_id,
         p.name,
         p.brand,
         p.category,
         p.description,
         p.sku,
         p.stock::numeric,
         CASE WHEN v_preco THEN p.price::numeric ELSE NULL END,
         p.image_url,
         p.image_thumbnail_url
    FROM public.products p
   WHERE p.company_id = p_empresa_id
     AND p.hidden = false
     AND NOT EXISTS (
           SELECT 1
             FROM public.brand_logos b
            WHERE b.company_id = p.company_id
              AND b.hidden_from_store = true
              AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand)
          )
     AND (p_ids IS NULL OR p.id = ANY(p_ids))
   ORDER BY p.sku NULLS LAST, p.name;
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) IS
  'Produtos das secoes/destaques da loja virtual, com mascara de preco. Lista os mesmos produtos do catalogo geral.';

REVOKE ALL ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) TO anon, authenticated, service_role;

-- 5) Facetas (marcas/categorias) da vitrine ----------------------------------
CREATE OR REPLACE FUNCTION public.store_catalog_facets(_company uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'brands', COALESCE((SELECT jsonb_agg(b) FROM (
        SELECT DISTINCT p.brand AS b
          FROM public.store_catalog_public p
         WHERE p.company_id = _company
           AND NULLIF(btrim(p.brand), '') IS NOT NULL) x), '[]'::jsonb),
    'categories', COALESCE((SELECT jsonb_agg(c) FROM (
        SELECT DISTINCT p.category AS c
          FROM public.store_catalog_public p
         WHERE p.company_id = _company
           AND NULLIF(btrim(p.category), '') IS NOT NULL) y), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.store_catalog_facets(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_catalog_facets(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.store_catalog_facets(uuid) IS
  'Marcas e categorias legadas do catalogo publico da loja (agregacao no banco).';

-- 6) Vitrine lista o catalogo COMPLETO por padrao -----------------------------
UPDATE public.companies
   SET store_default_stock_filter = 'all'
 WHERE store_default_stock_filter = 'available';

-- Grants dos helpers -------------------------------------------------------
REVOKE ALL ON FUNCTION public.loja_precos_publicos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_precos_publicos(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_visibilidade_precos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_visibilidade_precos(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_get_visibilidade_precos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_get_visibilidade_precos(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_set_visibilidade_precos(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_set_visibilidade_precos(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_acesso_aprovado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_acesso_aprovado(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_catalogo_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_catalogo_acesso(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.loja_meu_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_acesso(uuid) TO authenticated, service_role;
