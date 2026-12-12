CREATE OR REPLACE FUNCTION public.loja_pode_gerenciar_lojistas(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT p.role::text = 'admin' FROM public.profiles p WHERE p.id = auth.uid()),
           false)
      OR public.has_company_role(p_empresa_id, 'OWNER'::membership_role)
      OR public.member_can(p_empresa_id, 'manage_access_requests');
$$;
REVOKE ALL ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) IS
  'Pode listar e decidir o vinculo de lojistas da distribuidora: OWNER, admin da plataforma ou membro ativo com a permissao manage_access_requests.';

CREATE OR REPLACE FUNCTION public.loja_preco_liberado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
           (SELECT p.role::text = 'admin' FROM public.profiles p WHERE p.id = auth.uid()),
           false)
      OR public.is_member_of(p_empresa_id)
      OR EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_empresa_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'aprovado'
         )
      OR EXISTS (
           SELECT 1
             FROM public.acessos_loja a
            WHERE a.empresa_id = p_empresa_id
              AND a.user_id = auth.uid()
              AND a.status = 'aprovado'
         )
      OR EXISTS (
           SELECT 1
             FROM public.customer_profiles cp
            WHERE cp.user_id = auth.uid()
              AND EXISTS (
                   SELECT 1
                     FROM public.distributor_customers dc
                    WHERE dc.company_id = p_empresa_id
                      AND dc.customer_id = cp.id
                      AND dc.status = 'approved'
                 )
         );
$$;
REVOKE ALL ON FUNCTION public.loja_preco_liberado(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_preco_liberado(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.loja_preco_liberado(uuid) IS
  'O preco da loja pode ser exibido ao solicitante atual: equipe/admin ou lojista com vinculo aprovado (distribuidor_lojistas ou acessos_loja).';

DROP POLICY IF EXISTS "distribuidora le os lojistas vinculados" ON public.distribuidor_lojistas;
CREATE POLICY "distribuidora le os lojistas vinculados"
  ON public.distribuidor_lojistas FOR SELECT TO authenticated
  USING (public.loja_pode_gerenciar_lojistas(distribuidor_id));

CREATE OR REPLACE FUNCTION public.loja_meu_vinculo(p_distribuidor_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT dl.status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.loja_meu_vinculo(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_vinculo(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_vinculo(uuid) IS
  'Status do vinculo do lojista logado com a distribuidora: pendente | aprovado | bloqueado (null quando nao existe vinculo).';

CREATE OR REPLACE FUNCTION public.loja_meu_vinculo_detalhes()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT jsonb_build_object(
      'status', dl.status,
      'nome_loja', dl.nome_loja,
      'distribuidor_id', dl.distribuidor_id,
      'distribuidor_nome', c.store_display_name,
      'distribuidor_slug', c.slug,
      'distribuidor_logo_url', c.logo_url
    )
      FROM public.distribuidor_lojistas dl
      JOIN public.companies c ON c.id = dl.distribuidor_id
     WHERE dl.usuario_id = auth.uid()
     ORDER BY dl.updated_at DESC
     LIMIT 1
  ), 'null'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.loja_meu_vinculo_detalhes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_meu_vinculo_detalhes() TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_meu_vinculo_detalhes() IS
  'Vinculo mais recente do lojista logado (status e dados da distribuidora) ou null.';

CREATE OR REPLACE FUNCTION public.loja_possui_vinculo_lojista()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.distribuidor_lojistas dl
     WHERE dl.usuario_id = auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION public.loja_possui_vinculo_lojista() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_possui_vinculo_lojista() TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_possui_vinculo_lojista() IS
  'O usuario logado possui vinculo de lojista em alguma distribuidora.';

CREATE OR REPLACE FUNCTION public.loja_solicitar_vinculo(
  p_distribuidor_id uuid,
  p_nome_loja       text,
  p_cnpj            text,
  p_telefone        text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existente text;
  v_empresa   uuid;
  v_nome      text := btrim(COALESCE(p_nome_loja, ''));
  v_cnpj      text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_telefone  text := btrim(COALESCE(p_telefone, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario entrar na conta para solicitar o acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF p_distribuidor_id IS NULL THEN
    RAISE EXCEPTION 'Distribuidora invalida.' USING ERRCODE = '22023';
  END IF;

  SELECT c.id INTO v_empresa
    FROM public.companies c
   WHERE c.id = p_distribuidor_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Distribuidora nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  IF v_nome = '' THEN
    RAISE EXCEPTION 'Informe o nome da loja.' USING ERRCODE = '22023';
  END IF;

  IF v_cnpj <> '' AND length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido: informe os 14 digitos do CNPJ.' USING ERRCODE = '22023';
  END IF;

  SELECT dl.status INTO v_existente
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;

  IF v_existente IS NOT NULL THEN
    IF v_existente IN ('aprovado', 'bloqueado') THEN
      RETURN jsonb_build_object('status', v_existente, 'criado', false);
    END IF;

    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           cnpj = NULLIF(v_cnpj, ''),
           telefone = NULLIF(v_telefone, ''),
           status = 'pendente',
           updated_at = now()
     WHERE distribuidor_id = p_distribuidor_id
       AND usuario_id = auth.uid();

    RETURN jsonb_build_object('status', 'pendente', 'criado', false);
  END IF;

  INSERT INTO public.distribuidor_lojistas (
    distribuidor_id, usuario_id, nome_loja, cnpj, telefone, status
  )
  VALUES (
    p_distribuidor_id, auth.uid(), v_nome, NULLIF(v_cnpj, ''), NULLIF(v_telefone, ''), 'pendente'
  );

  RETURN jsonb_build_object('status', 'pendente', 'criado', true);
END;
$$;
REVOKE ALL ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) IS
  'Cria (ou atualiza) o vinculo do lojista logado com a distribuidora, sempre com status pendente.';

CREATE OR REPLACE FUNCTION public.loja_listar_lojistas(
  p_distribuidor_id uuid,
  p_status          text DEFAULT NULL,
  p_busca           text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  usuario_id uuid,
  nome_loja text,
  cnpj text,
  telefone text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  usuario_nome text,
  usuario_email text,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text := lower(btrim(COALESCE(p_status, '')));
  v_busca  text := lower(btrim(COALESCE(p_busca, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(p_distribuidor_id) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para gerenciar os lojistas desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT dl.id,
         dl.usuario_id,
         dl.nome_loja,
         dl.cnpj,
         dl.telefone,
         dl.status,
         dl.created_at,
         dl.updated_at,
         pr.name,
         pr.email,
         count(*) OVER ()::bigint
    FROM public.distribuidor_lojistas dl
    LEFT JOIN public.profiles pr ON pr.id = dl.usuario_id
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND (v_status = '' OR dl.status = v_status)
     AND (
           v_busca = ''
        OR COALESCE(dl.nome_loja, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.cnpj, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.telefone, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.name, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.email, '') ILIKE '%' || v_busca || '%'
     )
   ORDER BY CASE dl.status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
            dl.updated_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.loja_listar_lojistas(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_listar_lojistas(uuid, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_listar_lojistas(uuid, text, text) IS
  'Lista os lojistas vinculados a distribuidora, com filtro por status e busca.';

CREATE OR REPLACE FUNCTION public.loja_decidir_lojista(
  p_id     uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text := lower(btrim(COALESCE(p_status, '')));
  v_empresa uuid;
  v_atual  text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('pendente', 'aprovado', 'bloqueado') THEN
    RAISE EXCEPTION 'Status invalido: %. Use pendente, aprovado ou bloqueado.', p_status
      USING ERRCODE = '22023';
  END IF;

  SELECT dl.distribuidor_id, dl.status INTO v_empresa, v_atual
    FROM public.distribuidor_lojistas dl
   WHERE dl.id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vinculo nao encontrado.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.loja_pode_gerenciar_lojistas(v_empresa) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para gerenciar os lojistas desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.distribuidor_lojistas
     SET status = v_status,
         updated_at = now()
   WHERE id = p_id;

  RETURN jsonb_build_object('status', v_status, 'status_anterior', v_atual);
END;
$$;
REVOKE ALL ON FUNCTION public.loja_decidir_lojista(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_decidir_lojista(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.loja_decidir_lojista(uuid, text) IS
  'Aprova, bloqueia ou devolve para pendente o vinculo de um lojista da distribuidora.';
