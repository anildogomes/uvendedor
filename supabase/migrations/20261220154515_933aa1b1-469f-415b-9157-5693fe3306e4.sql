CREATE OR REPLACE FUNCTION public.loja_solicitar_acesso(
  p_empresa_id uuid,
  p_cnpj text,
  p_razao_social text DEFAULT NULL::text,
  p_nome_contato text DEFAULT NULL::text,
  p_email text DEFAULT NULL::text,
  p_telefone text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cnpj text;
  v_vinc_id uuid;
  v_vinc_status text;
  v_nome text;
  v_razao text;
  v_fantasia text;
  v_telefone text;
  v_criado boolean := false;
  v_final_status text := 'pendente';
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501'; END IF;
  IF p_empresa_id IS NULL THEN RAISE EXCEPTION 'Informe a empresa.' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_empresa_id) THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_cnpj := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  IF length(v_cnpj) <> 14 OR NOT public.loja_cnpj_valido(v_cnpj) THEN
    RAISE EXCEPTION 'CNPJ invalido.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(btrim(p_nome_contato), '') = '' THEN RAISE EXCEPTION 'Informe o nome do contato.' USING ERRCODE = '22023'; END IF;
  IF COALESCE(btrim(p_email), '') = '' THEN RAISE EXCEPTION 'Informe o e-mail.' USING ERRCODE = '22023'; END IF;

  v_razao := NULLIF(btrim(COALESCE(p_razao_social, '')), '');
  v_fantasia := NULLIF(btrim(COALESCE(p_nome_contato, '')), '');
  v_nome := COALESCE(v_fantasia, v_razao, 'Loja');
  v_telefone := NULLIF(btrim(COALESCE(p_telefone, '')), '');

  SELECT dl.id, dl.status INTO v_vinc_id, v_vinc_status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id AND dl.usuario_id = v_uid LIMIT 1;
  IF v_vinc_status = 'bloqueado' THEN
    RETURN jsonb_build_object('status', 'bloqueado', 'criado', false,
      'mensagem', 'Seu acesso a esta distribuidora esta suspenso.');
  END IF;

  -- Nao consultamos nem reutilizamos a aprovacao de outro CNPJ/usuario.
  IF v_vinc_id IS NULL THEN
    INSERT INTO public.distribuidor_lojistas (
      distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
    ) VALUES (p_empresa_id, v_uid, v_nome, v_razao, v_fantasia, v_cnpj, v_telefone, 'pendente')
    ON CONFLICT (distribuidor_id, usuario_id) DO NOTHING;
    v_criado := true;
  ELSE
    v_final_status := CASE WHEN v_vinc_status = 'aprovado' THEN 'aprovado' ELSE 'pendente' END;
    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           razao_social = COALESCE(v_razao, razao_social),
           nome_fantasia = COALESCE(v_fantasia, nome_fantasia),
           cnpj = v_cnpj,
           telefone = COALESCE(v_telefone, telefone),
           status = v_final_status,
           updated_at = now()
     WHERE id = v_vinc_id;
  END IF;

  RETURN jsonb_build_object('status', v_final_status, 'criado', v_criado,
    'mensagem', CASE WHEN v_final_status = 'aprovado'
      THEN 'Seu acesso ja estava aprovado nesta distribuidora.'
      ELSE 'Solicitacao enviada! A distribuidora ira analisar seu cadastro.' END);
END
$$;
REVOKE ALL ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.image_upload_summary(
  _company uuid, _from timestamptz, _to timestamptz
)
RETURNS TABLE(user_name text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, app_private
AS $$
  WITH produtos_do_periodo AS (
    SELECT DISTINCT a.entity_id
      FROM public.audit_log a
     WHERE a.company_id = _company AND a.action = 'product.image.upload'
       AND a.user_id IS NOT NULL AND a.entity_id IS NOT NULL
       AND a.created_at >= _from AND a.created_at < _to
  ), historico AS (
    SELECT a.*, row_number() OVER (PARTITION BY a.entity_id ORDER BY a.created_at, a.id) AS ordem
      FROM public.audit_log a
      JOIN produtos_do_periodo pp ON pp.entity_id = a.entity_id
     WHERE a.company_id = _company AND a.action = 'product.image.upload' AND a.user_id IS NOT NULL
  )
  SELECT COALESCE(NULLIF(p.name, ''), NULLIF(h.user_name, ''), 'Usuário'), h.created_at
    FROM historico h LEFT JOIN public.profiles p ON p.id = h.user_id
   WHERE public.is_member_of(_company) AND h.ordem = 1
     AND COALESCE(h.metadata->>'had_previous_image', 'false') <> 'true'
     AND h.created_at >= _from AND h.created_at < _to
   ORDER BY h.created_at
$$;
REVOKE ALL ON FUNCTION app_private.image_upload_summary(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.image_upload_summary(uuid, timestamptz, timestamptz) TO authenticated, service_role;

DO $$
BEGIN
  IF pg_get_functiondef('public.loja_solicitar_acesso(uuid,text,text,text,text,text)'::regprocedure)
     LIKE '%acessos_loja_cnpj_links%' THEN
    RAISE EXCEPTION 'A solicitacao ainda contem vinculo automatico por CNPJ.';
  END IF;
END
$$;