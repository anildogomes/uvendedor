-- -----------------------------------------------------------------------------
-- Estoque visível na loja virtual (igual ao CRM)
--
-- 1) `companies.store_show_stock` passa a ser VERDADEIRO por padrão: a loja
--    virtual mostra a quantidade em estoque dos produtos, como no CRM.
--    O gestor continua podendo DESLIGAR a exibição em
--    "Meu site > Personalizar loja > Mostrar quantidade em estoque".
--
-- 2) `obter_produtos_loja_por_ids` (produtos das seções/destaques) deixa de
--    esconder silenciosamente os produtos SEM estoque: passa a listar os
--    mesmos produtos do catálogo geral (a vitrine lista TODOS os produtos
--    publicados da empresa, com ou sem estoque).
--
-- Nenhuma tabela/politica existente é alterada; apenas a coluna de
-- configuração da loja e a função de leitura das seções.
-- -----------------------------------------------------------------------------

-- 1) Mostrar estoque por padrão -------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'companies'
       AND column_name = 'store_show_stock'
  ) THEN
    EXECUTE 'ALTER TABLE public.companies ALTER COLUMN store_show_stock SET DEFAULT true';
    -- Empresas que nunca ligaram a opção (mantidas no padrão antigo `false`)
    -- passam a exibir o estoque da vitrine.
    EXECUTE 'UPDATE public.companies SET store_show_stock = true WHERE store_show_stock = false';
  END IF;
END $$;

-- 2) Seções/destaques: mesmos produtos do catálogo geral ------------------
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
     AND (p_ids IS NULL OR p.id = ANY(p_ids))
     AND (
       NOT v_bloqueada
       OR v_membro
       OR v_admin
     )
   ORDER BY p.sku NULLS LAST, p.name;
END $$;

COMMENT ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) IS
  'Produtos das secoes/destaques da loja virtual, com mascara de preco. Lista os mesmos produtos do catalogo geral (sem esconder os que estao sem estoque).';

REVOKE ALL ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_produtos_loja_por_ids(uuid, uuid[]) TO anon, authenticated, service_role;
