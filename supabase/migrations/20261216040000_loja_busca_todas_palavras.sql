-- Busca da loja virtual igual a do CRM: o texto digitado só encontra o
-- produto quando TODAS as palavras casarem (E lógico entre os termos).
--
-- Antes a RPC unia os termos com OU (`EXISTS` por token) e ordenava por
-- referência, devolvendo só a primeira página (60 itens). Com "EMBL ECO",
-- produtos que tinham apenas "ECO" ocupavam a página e os EMBLEMA ECONO
-- ficavam de fora, deixando a vitrine sem resultado. O CRM mostra os dois.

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
          FROM unnest(regexp_split_to_array(trim(p_busca), '\s+')) AS tok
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
       OR NOT EXISTS (
            SELECT 1
              FROM unnest(v_tokens) AS tok
             WHERE NOT (
                   p.name ILIKE '%' || tok || '%'
                OR COALESCE(p.brand, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.sku, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.category, '') ILIKE '%' || tok || '%'
                OR COALESCE(p.description, '') ILIKE '%' || tok || '%'
             )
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
  'Catalogo paginado da loja virtual com mascara de preco. A busca exige TODAS as palavras digitadas (mesmo criterio do CRM).';

REVOKE ALL ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_pagina(uuid, text, text, text, uuid, uuid[], text, boolean, integer, integer) TO anon, authenticated, service_role;
