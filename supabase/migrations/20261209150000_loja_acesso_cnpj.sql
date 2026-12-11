-- -------------------------------------------------------------
-- Solicitacao de acesso a loja virtual por CNPJ
--
-- Complementa `20261209120000_loja_acessos_visibilidade_precos.sql` e
-- `20261209130000_loja_catalogo_mascarado.sql`:
--
--  - `acessos_loja_cnpj_links` -> vinculo entre um USUARIO e um CNPJ
--    aprovado pela distribuidora (o CNPJ e da empresa do lojista; varios
--    usuarios podem pertencer a mesma empresa);
--  - `loja_cnpj_valido`       -> validacao dos digitos verificadores;
--  - `loja_solicitar_acesso`  -> RPC (SECURITY DEFINER) que registra a
--    solicitacao como 'pendente', resolve duplicidade e libera o acesso
--    automaticamente quando o CNPJ ja esta aprovado na distribuidora;
--  - `loja_acesso_aprovado`, `loja_meu_acesso` e `loja_preco_visivel`
--    passam a considerar o vinculo por CNPJ.
--
-- Regra central: a validacao (CNPJ, duplicidade e aprovacao) acontece NO
-- BANCO — o frontend nunca e a unica barreira.
-- -------------------------------------------------------------

-- -------------------------------------------------------------
-- 1) Vinculo usuario <-> CNPJ aprovado
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.acessos_loja_cnpj_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  cnpj        text NOT NULL,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acessos_loja_cnpj_links_unico UNIQUE (empresa_id, cnpj, user_id)
);

COMMENT ON TABLE public.acessos_loja_cnpj_links IS
  'Vincula um usuario da loja virtual a um CNPJ aprovado pela distribuidora.';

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

-- Sem INSERT/UPDATE/DELETE para o cliente: o vinculo e criado apenas pela
-- RPC `loja_solicitar_acesso` (SECURITY DEFINER).

GRANT SELECT ON public.acessos_loja_cnpj_links TO authenticated;
GRANT ALL ON public.acessos_loja_cnpj_links TO service_role;
REVOKE ALL ON public.acessos_loja_cnpj_links FROM anon;

-- -------------------------------------------------------------
-- 2) Validacao do CNPJ (14 digitos + digitos verificadores)
-- -------------------------------------------------------------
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

  -- Sequencias de digitos iguais (11111111111111) nao sao CNPJs validos.
  IF d ~ '^(\d)\1{13}$' THEN
    RETURN false;
  END IF;

  -- Primeiro digito verificador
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

  -- Segundo digito verificador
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

COMMENT ON FUNCTION public.loja_cnpj_valido(text) IS
  'Valida um CNPJ (14 digitos e digitos verificadores).';

REVOKE ALL ON FUNCTION public.loja_cnpj_valido(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.loja_cnpj_valido(text) TO anon, authenticated, service_role;

-- -------------------------------------------------------------
-- 3) Acesso aprovado por CNPJ (usuario vinculado a um CNPJ aprovado)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_acesso_aprovado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.role(), 'service_role') = 'service_role'
      OR EXISTS (
           SELECT 1
             FROM public.acessos_loja a
            WHERE a.empresa_id = p_empresa_id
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
$$;

COMMENT ON FUNCTION public.loja_acesso_aprovado(uuid) IS
  'Usuario com acesso aprovado a loja (por vinculo proprio ou por CNPJ aprovado na distribuidora).';

REVOKE ALL ON FUNCTION public.loja_acesso_aprovado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_acesso_aprovado(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 4) Status do pedido do usuario ( proprio ou via CNPJ)
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_meu_acesso(p_empresa_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status    text;
  v_proprio   text;
  v_vinculado text;
BEGIN
  IF p_empresa_id IS NULL OR auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  -- Pedido proprio
  BEGIN
    EXECUTE $q$
      SELECT a.status
        FROM public.acessos_loja a
       WHERE a.empresa_id = $1
         AND a.user_id = auth.uid()
       ORDER BY a.criado_em DESC
       LIMIT 1
    $q$ INTO v_proprio USING p_empresa_id;
  EXCEPTION WHEN undefined_table THEN
    v_proprio := NULL;
  END;

  -- Pedido feito pelo CNPJ da empresa do usuario
  BEGIN
    EXECUTE $q$
      SELECT a.status
        FROM public.acessos_loja a
        JOIN public.acessos_loja_cnpj_links l
          ON l.empresa_id = a.empresa_id
         AND l.cnpj = a.cnpj
       WHERE a.empresa_id = $1
         AND l.user_id = auth.uid()
       ORDER BY a.criado_em DESC
       LIMIT 1
    $q$ INTO v_vinculado USING p_empresa_id;
  EXCEPTION WHEN undefined_table OR undefined_function THEN
    v_vinculado := NULL;
  END;

  -- Um acesso APROVADO (seja pelo pedido proprio, seja pelo CNPJ da
  -- empresa) sempre tem precedencia sobre um pedido recusado antigo.
  IF v_proprio = 'aprovado' OR v_vinculado = 'aprovado' THEN
    RETURN 'aprovado';
  END IF;

  v_status := COALESCE(v_proprio, v_vinculado);
  RETURN v_status;
END $$;

COMMENT ON FUNCTION public.loja_meu_acesso(uuid) IS
  'Status do pedido de acesso do usuario na loja (''pendente'', ''aprovado'', ''recusado'', ''bloqueado'' ou NULL).';

REVOKE ALL ON FUNCTION public.loja_meu_acesso(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.loja_meu_acesso(uuid) TO authenticated, service_role;

-- -------------------------------------------------------------
-- 5) Preco visivel: considera o vinculo por CNPJ aprovado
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

  -- Acesso APROVADO (proprio ou via CNPJ aprovado).
  BEGIN
    EXECUTE $q$
      SELECT COALESCE(auth.role(), 'service_role') = 'service_role'
          OR EXISTS (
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

  IF COALESCE(v_vis, 'publica') = 'privada' THEN
    RETURN v_acesso;
  END IF;

  IF NOT COALESCE(v_show, true) THEN
    RETURN v_acesso;
  END IF;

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
-- 6) RPC: solicitar acesso (registra 'pendente' e resolve duplicidade)
-- -------------------------------------------------------------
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
    RAISE EXCEPTION 'CNPJ invalido: informe os 14 digitos do CNPJ.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_cnpj_valido(v_cnpj) THEN
    RAISE EXCEPTION 'CNPJ invalido: os digitos verificadores nao conferem.'
      USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_nome_contato), '') = '' THEN
    RAISE EXCEPTION 'Informe o nome do contato.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_email), '') = '' OR btrim(p_email) !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Informe um e-mail valido.' USING ERRCODE = '22023';
  END IF;

  -- Ja existe pedido para este CNPJ nesta distribuidora?
  SELECT a.id, a.status, a.user_id
    INTO v_existe, v_status, v_dono
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.cnpj = v_cnpj
   LIMIT 1;

  IF FOUND THEN
    -- Vincula o usuario ao CNPJ (o vinculo e a base da liberacao).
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

  -- Novo pedido: sempre 'pendente' (a aprovacao e manual).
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
