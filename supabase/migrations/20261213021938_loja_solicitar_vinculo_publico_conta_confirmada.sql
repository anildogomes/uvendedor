CREATE OR REPLACE FUNCTION public.loja_solicitar_vinculo_publico(
  p_distribuidor_id uuid,
  p_user_id uuid,
  p_email text,
  p_nome_loja text,
  p_razao_social text DEFAULT NULL,
  p_nome_fantasia text DEFAULT NULL,
  p_cnpj text DEFAULT NULL,
  p_telefone text DEFAULT NULL,
  p_legacy boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_email    text := lower(btrim(COALESCE(p_email, '')));
  v_nome     text := btrim(COALESCE(p_nome_loja, ''));
  v_fantasia text := btrim(COALESCE(p_nome_fantasia, ''));
  v_razao    text := btrim(COALESCE(p_razao_social, ''));
  v_cnpj     text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_telefone text := btrim(COALESCE(p_telefone, ''));
  v_existente text;
BEGIN
  IF p_distribuidor_id IS NULL OR p_user_id IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Dados invalidos.' USING ERRCODE = '22023';
  END IF;

  IF v_nome = '' THEN
    RAISE EXCEPTION 'Informe o nome da loja.' USING ERRCODE = '22023';
  END IF;

  IF v_cnpj <> '' AND length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido: informe os 14 digitos do CNPJ.' USING ERRCODE = '22023';
  END IF;

  IF v_cnpj <> '' AND NOT public.loja_cnpj_valido(v_cnpj) THEN
    RAISE EXCEPTION 'CNPJ invalido: os digitos verificadores nao conferem.' USING ERRCODE = '22023';
  END IF;

  -- Prova de posse da conta: a conta precisa ter sido criada agora (nos
  -- ultimos 30 minutos) e ter o e-mail informado. Aceita tanto a conta
  -- recem-criada e ainda NAO confirmada (cadastro pelo navegador) quanto a
  -- conta recem-criada e ja confirmada pelo servidor (service role), que e
  -- o caminho do novo lojista. Sem isso, qualquer visitante poderia
  -- registrar pedido em nome de terceiros.
  IF NOT EXISTS (
    SELECT 1
      FROM auth.users u
     WHERE u.id = p_user_id
       AND lower(COALESCE(u.email, '')) = v_email
       AND u.created_at > now() - interval '30 minutes'
       AND (
         u.email_confirmed_at IS NULL
         OR u.email_confirmed_at > now() - interval '30 minutes'
       )
  ) THEN
    RAISE EXCEPTION 'Conta nao validada para solicitar o acesso. Entre com a sua senha na aba Ja sou cliente e solicite o acesso novamente.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_distribuidor_id) THEN
    RAISE EXCEPTION 'Distribuidora nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  SELECT dl.status INTO v_existente
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = p_user_id
   LIMIT 1;

  IF v_existente IS NOT NULL THEN
    IF v_existente IN ('aprovado', 'bloqueado') THEN
      RETURN jsonb_build_object('status', v_existente, 'criado', false);
    END IF;

    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           razao_social = NULLIF(v_razao, ''),
           nome_fantasia = NULLIF(v_fantasia, ''),
           cnpj = NULLIF(v_cnpj, ''),
           telefone = NULLIF(v_telefone, ''),
           status = 'pendente',
           updated_at = now()
     WHERE distribuidor_id = p_distribuidor_id
       AND usuario_id = p_user_id;

    RETURN jsonb_build_object('status', 'pendente', 'criado', false);
  END IF;

  INSERT INTO public.distribuidor_lojistas (
    distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
  )
  VALUES (
    p_distribuidor_id, p_user_id, v_nome, NULLIF(v_razao, ''), NULLIF(v_fantasia, ''),
    NULLIF(v_cnpj, ''), NULLIF(v_telefone, ''), 'pendente'
  );

  -- Loja com PRECOS privados: o pedido entra tambem na fila legada por CNPJ
  -- (`acessos_loja`), que e a fila de aprovacao desse modo no CRM.
  IF p_legacy AND v_cnpj <> '' THEN
    INSERT INTO public.acessos_loja (
      empresa_id, user_id, cnpj, razao_social, nome_contato, email, telefone, status
    )
    VALUES (
      p_distribuidor_id, p_user_id, v_cnpj,
      NULLIF(v_razao, ''),
      COALESCE(NULLIF(v_fantasia, ''), NULLIF(v_razao, ''), v_email),
      v_email,
      NULLIF(v_telefone, ''),
      'pendente'
    )
    ON CONFLICT (empresa_id, cnpj) DO NOTHING;

    INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
    VALUES (p_distribuidor_id, v_cnpj, p_user_id)
    ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object('status', 'pendente', 'criado', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.loja_solicitar_vinculo_publico(uuid, uuid, text, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_vinculo_publico(uuid, uuid, text, text, text, text, text, text, boolean) TO service_role;
