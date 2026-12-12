CREATE OR REPLACE FUNCTION public.b2b_store_type(p_company_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT c.store_type FROM public.companies c WHERE c.id = p_company_id),
           'public');
$$;
REVOKE ALL ON FUNCTION public.b2b_store_type(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_type(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.b2b_store_type(uuid) IS
  'Tipo da loja virtual da empresa: public ou private.';

CREATE OR REPLACE FUNCTION public.b2b_set_store_type(
  p_company_id uuid,
  p_type       text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text := lower(btrim(COALESCE(p_type, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado para alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  IF v_type NOT IN ('public', 'private') THEN
    RAISE EXCEPTION 'Tipo de loja virtual invalido: %. Use public ou private.', p_type
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(p_company_id) THEN
    RAISE EXCEPTION 'Apenas o dono da distribuidora ou um usuario autorizado pode alterar o tipo da loja virtual.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.companies
     SET store_type = v_type,
         updated_at = now()
   WHERE id = p_company_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = '22023';
  END IF;

  RETURN v_type;
END;
$$;
REVOKE ALL ON FUNCTION public.b2b_set_store_type(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_set_store_type(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.b2b_set_store_type(uuid, text) IS
  'Define o tipo da loja virtual (public | private). Exige OWNER, admin ou a permissao manage_access_requests.';

CREATE OR REPLACE FUNCTION public.loja_acesso_aprovado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.loja_preco_liberado(p_empresa_id);
$$;
REVOKE ALL ON FUNCTION public.loja_acesso_aprovado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_acesso_aprovado(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_acesso_aprovado(uuid) IS
  'O solicitante atual tem acesso aprovado a loja (equipe, admin ou vinculo de lojista aprovado).';

CREATE OR REPLACE FUNCTION public.loja_precos_publicos(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_show boolean;
  v_vis  text;
  v_type text;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT COALESCE(c.show_prices, false),
         COALESCE(c.visibilidade_precos, 'publica'),
         COALESCE(c.store_type, 'public')
    INTO v_show, v_vis, v_type
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  IF LOWER(COALESCE(v_type, 'public')) = 'private' THEN
    RETURN public.loja_preco_liberado(p_empresa_id);
  END IF;

  IF lower(btrim(COALESCE(v_vis, 'publica'))) = 'privada' THEN
    RETURN public.loja_preco_liberado(p_empresa_id);
  END IF;

  IF NOT COALESCE(v_show, false) THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_precos_publicos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_precos_publicos(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_precos_publicos(uuid) IS
  'O preco da loja pode ser enviado ao solicitante: loja privada ou com precos privados exigem vinculo de lojista aprovado.';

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

  SELECT dl.status INTO v_status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;

  IF v_status IS NOT NULL THEN
    RETURN v_status;
  END IF;

  SELECT a.status INTO v_status
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.user_id = auth.uid()
   LIMIT 1;

  RETURN v_status;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_meu_acesso(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_acesso(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_acesso(uuid) IS
  'Status de acesso do visitante na loja (pendente | aprovado | recusado | bloqueado).';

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
  v_novo   boolean := false;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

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

  IF COALESCE(auth.role(), 'service_role') = 'service_role' THEN
    RETURN true;
  END IF;

  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.distribuidor_lojistas dl
                WHERE dl.distribuidor_id = $1
                  AND dl.usuario_id = auth.uid()
                  AND dl.status = 'aprovado'
             )
    $q$ INTO v_novo USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_novo := false;
  END;
  v_novo := COALESCE(v_novo, false);

  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.acessos_loja a
                WHERE a.empresa_id = $1
                  AND a.status = 'aprovado'
                  AND (
                       a.user_id = auth.uid()
                    OR EXISTS (
                         SELECT 1
                           FROM public.acessos_loja_cnpj_links l
                          WHERE l.empresa_id = a.empresa_id
                            AND l.cnpj = a.cnpj
                            AND l.user_id = auth.uid()
                       )
                  )
             )
    $q$ INTO v_acesso USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_acesso := false;
  END;
  v_acesso := COALESCE(v_acesso, false);

  IF public.loja_pode_gerenciar_lojistas(p_empresa_id) THEN
    RETURN true;
  END IF;
  IF COALESCE(public.is_member_of(p_empresa_id), false) THEN
    RETURN true;
  END IF;

  IF v_novo OR v_acesso THEN
    RETURN true;
  END IF;

  IF COALESCE(v_vis, 'publica') = 'privada' THEN
    RETURN false;
  END IF;

  IF NOT COALESCE(v_show, true) THEN
    RETURN false;
  END IF;

  IF LOWER(COALESCE(v_tipo, 'public')) IN ('private', 'privada') THEN
    RETURN false;
  END IF;

  RETURN true;
END $$;

COMMENT ON FUNCTION public.loja_preco_visivel(uuid) IS
  'Informa se o preco da loja pode ser exibido para o visitante atual (mascara de preco no banco).';

REVOKE ALL ON FUNCTION public.loja_preco_visivel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_preco_visivel(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_store_prices(
  p_company_id uuid,
  p_product_ids uuid[]
)
RETURNS TABLE (
  product_id uuid,
  name text,
  sku text,
  stock numeric,
  price numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_approved boolean := false;
  v_private boolean := false;
  v_vinculo boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para consultar precos protegidos.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = v_profile
       AND dc.status = 'approved'
  ) INTO v_approved;

  BEGIN
    EXECUTE $q$
      SELECT EXISTS (
               SELECT 1
                 FROM public.distribuidor_lojistas dl
                WHERE dl.distribuidor_id = $1
                  AND dl.usuario_id = auth.uid()
                  AND dl.status = 'aprovado'
             )
    $q$ INTO v_vinculo USING p_company_id;
  EXCEPTION WHEN undefined_table THEN
    v_vinculo := false;
  END;
  v_vinculo := COALESCE(v_vinculo, false);

  v_private := public.b2b_store_type(p_company_id) = 'private';

  IF v_private THEN
    IF NOT (v_vinculo OR v_approved) THEN
      RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (v_approved OR v_vinculo) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id,
         p.name,
         p.sku,
         p.stock,
         CASE
           WHEN v_private THEN public.b2b_effective_price(p_company_id, v_profile, p.id)
           ELSE public.b2b_effective_price_for_current(p_company_id, p.id)
         END
    FROM public.products p
   WHERE p.company_id = p_company_id
     AND p.hidden = false
     AND p.id = ANY(COALESCE(p_product_ids, ARRAY[]::uuid[]));
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_store_prices(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_store_prices(uuid, uuid[]) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_prices(uuid, uuid[]) IS
  'Precos protegidos dos produtos informados. Exige lojista autenticado com vinculo aprovado.';

CREATE OR REPLACE FUNCTION public.b2b_store_private_access_granted(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR public.is_member_of(p_company_id)
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_company_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'aprovado'
         )
    )
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
           SELECT 1
             FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid()
              AND COALESCE(cp.status, 'active') <> 'blocked'
              AND EXISTS (
                   SELECT 1
                     FROM public.distributor_customers dc
                    WHERE dc.company_id = p_company_id
                      AND dc.customer_id = cp.id
                      AND dc.status = 'approved'
               )
         )
    );
$$;
REVOKE ALL ON FUNCTION public.b2b_store_private_access_granted(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_store_private_access_granted(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.b2b_store_private_access_granted(uuid) IS
  'Acesso a loja privada: equipe da distribuidora, admin ou lojista com vinculo aprovado.';
