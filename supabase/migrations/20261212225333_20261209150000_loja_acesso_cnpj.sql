CREATE TABLE IF NOT EXISTS public.acessos_loja_cnpj_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  cnpj        text NOT NULL,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acessos_loja_cnpj_links_unico UNIQUE (empresa_id, cnpj, user_id)
);

COMMENT ON TABLE public.acessos_loja_cnpj_links IS 'Vincula um usuario da loja virtual a um CNPJ aprovado pela distribuidora.';

CREATE INDEX IF NOT EXISTS acessos_loja_cnpj_links_empresa_idx
  ON public.acessos_loja_cnpj_links (empresa_id);
CREATE INDEX IF NOT EXISTS acessos_loja_cnpj_links_user_idx
  ON public.acessos_loja_cnpj_links (user_id);

ALTER TABLE public.acessos_loja_cnpj_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acessos_loja_cnpj_links cliente le proprios" ON public.acessos_loja_cnpj_links;
CREATE POLICY "acessos_loja_cnpj_links cliente le proprios"
  ON public.acessos_loja_cnpj_links
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT ON public.acessos_loja_cnpj_links TO authenticated;
GRANT ALL ON public.acessos_loja_cnpj_links TO service_role;
REVOKE ALL ON public.acessos_loja_cnpj_links FROM anon;

CREATE OR REPLACE FUNCTION public.loja_cnpj_valido(p_cnpj text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  d       text;
  i       integer;
  soma    integer;
  resto   integer;
  dv1     integer;
  dv2     integer;
  peso    integer;
BEGIN
  d := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');

  IF length(d) <> 14 THEN
    RETURN false;
  END IF;

  IF d ~ '^(\d)\1{13}$' THEN
    RETURN false;
  END IF;

  soma := 0;
  peso := 5;
  FOR i IN 1..12 LOOP
    soma := soma + (substring(d, i, 1)::integer * peso);
    IF peso = 2 THEN
      peso := 9;
    ELSE
      peso := peso - 1;
    END IF;
  END LOOP;
  resto := soma % 11;
  dv1 := CASE WHEN resto < 2 THEN 0 ELSE 11 - resto END;

  IF substring(d, 13, 1)::integer <> dv1 THEN
    RETURN false;
  END IF;

  soma := 0;
  peso := 6;
  FOR i IN 1..13 LOOP
    soma := soma + (substring(d, i, 1)::integer * peso);
    IF peso = 2 THEN
      peso := 9;
    ELSE
      peso := peso - 1;
    END IF;
  END LOOP;
  resto := soma % 11;
  dv2 := CASE WHEN resto < 2 THEN 0 ELSE 11 - resto END;

  RETURN substring(d, 14, 1)::integer = dv2;
END $$;

COMMENT ON FUNCTION public.loja_cnpj_valido(text) IS 'Valida um CNPJ (14 digitos e digitos verificadores).';

REVOKE ALL ON FUNCTION public.loja_cnpj_valido(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_cnpj_valido(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.loja_solicitar_acesso(
  p_empresa_id    uuid,
  p_cnpj          text,
  p_razao_social  text DEFAULT NULL,
  p_nome_contato  text DEFAULT NULL,
  p_email         text DEFAULT NULL,
  p_telefone      text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_cnpj     text;
  v_existe   uuid;
  v_status   text;
  v_dono     uuid;
  v_criado   boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Voce precisa entrar na conta para solicitar acesso.'
      USING ERRCODE = '42501';
  END IF;

  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Distribuidora invalida.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_empresa_id) THEN
    RAISE EXCEPTION 'Distribuidora nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  v_cnpj := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');

  IF length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido: informe os 14 digitos do CNPJ.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_cnpj_valido(v_cnpj) THEN
    RAISE EXCEPTION 'CNPJ invalido: os digitos verificadores nao conferem.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_nome_contato), '') = '' THEN
    RAISE EXCEPTION 'Informe o nome do contato.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_email), '') = '' OR btrim(p_email) !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Informe um e-mail valido.' USING ERRCODE = '22023';
  END IF;

  SELECT a.id, a.status, a.user_id
    INTO v_existe, v_status, v_dono
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.cnpj = v_cnpj
   LIMIT 1;

  IF FOUND THEN
    INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
    VALUES (p_empresa_id, v_cnpj, v_uid)
    ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;

    IF v_status = 'aprovado' THEN
      RETURN jsonb_build_object(
        'status', 'aprovado',
        'criado', false,
        'mensagem', 'Acesso liberado: este CNPJ ja esta aprovado nesta distribuidora.'
      );
    END IF;

    IF v_status IN ('recusado', 'bloqueado') THEN
      RETURN jsonb_build_object(
        'status', v_status,
        'criado', false,
        'mensagem', 'Este CNPJ nao tem acesso autorizado nesta distribuidora.'
      );
    END IF;

    IF v_dono = v_uid THEN
      RETURN jsonb_build_object(
        'status', 'pendente',
        'criado', false,
        'mensagem', 'Voce ja enviou uma solicitacao de acesso para esta loja. A distribuidora vai analisar seu cadastro.'
      );
    END IF;

    RETURN jsonb_build_object(
      'status', 'pendente',
      'criado', false,
      'mensagem', 'Ja existe uma solicitacao em analise para este CNPJ nesta distribuidora.'
    );
  END IF;

  INSERT INTO public.acessos_loja (
    empresa_id, user_id, cnpj, razao_social, nome_contato, email, telefone, status
  )
  VALUES (
    p_empresa_id, v_uid, v_cnpj,
    NULLIF(btrim(COALESCE(p_razao_social, '')), ''),
    btrim(p_nome_contato),
    btrim(p_email),
    NULLIF(btrim(COALESCE(p_telefone, '')), ''),
    'pendente'
  );

  INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
  VALUES (p_empresa_id, v_cnpj, v_uid)
  ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;

  v_criado := true;

  RETURN jsonb_build_object(
    'status', 'pendente',
    'criado', v_criado,
    'mensagem', 'Solicitacao enviada! A distribuidora vai analisar seu cadastro.'
  );
END $$;

COMMENT ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) IS
  'Registra a solicitacao de acesso a loja virtual (status pendente) e resolve duplicidade/aprovacao por CNPJ.';

REVOKE ALL ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) TO authenticated, service_role;
