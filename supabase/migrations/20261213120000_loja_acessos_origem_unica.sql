-- ============================================================================
-- LOJISTAS — ORIGEM ÚNICA DO PEDIDO + ESPELHO POR CNPJ
--
-- PROBLEMA RESOLVIDO
--   Um mesmo pedido de acesso era gravado em DUAS filas:
--     - `distribuidor_lojistas` (por lojista/usuário) — aba "Lojistas" do CRM;
--     - `acessos_loja` (por CNPJ) — fila legada das lojas com PREÇOS privados.
--   A duplicidade nascia na ORIGEM (no momento do pedido) e obrigava o CRM
--   a juntar as duas filas na listagem.
--
-- NOVO MODELO
--   1) `distribuidor_lojistas` = ÚNICA fonte de pedidos (por lojista).
--      Toda solicitação (loja privada e loja com preços privados) nasce aqui,
--      com status `pendente`.
--   2) `acessos_loja` = ESPELHO por CNPJ, criado NA APROVAÇÃO. É o registro
--      "este CNPJ está aprovado nesta distribuidora": alimenta a liberação
--      de preço da trilha legada e a liberação automática dos demais
--      usuários do mesmo CNPJ.
--   3) Suspender um lojista (vínculo `bloqueado`) revoga o acesso dele,
--      mesmo que o CNPJ esteja aprovado.
--
-- A listagem unificada do CRM (`loja_listar_solicitacoes_unificadas`) já
-- deduplica as duas filas por CNPJ/usuário: o espelho criado na aprovação
-- nunca aparece como um segundo pedido.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1) DECISÃO DA SOLICITAÇÃO (aba "Lojistas" do CRM)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_decidir_solicitacao(
  p_origem text,
  p_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_origem      text := lower(btrim(COALESCE(p_origem, '')));
  v_status      text := lower(btrim(COALESCE(p_status, '')));
  v_status_vinc text;
  v_empresa     uuid;
  v_usuario     uuid;
  v_cnpj        text;
  v_telefone    text;
  v_nome        text;
  v_razao       text;
  v_fantasia    text;
  v_contato     text;
  v_email       text;
  v_atual       text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF v_status NOT IN ('pendente', 'aprovado', 'bloqueado', 'recusado') THEN
    RAISE EXCEPTION 'Status invalido: %. Use pendente, aprovado, bloqueado ou recusado.', p_status
      USING ERRCODE = '22023';
  END IF;

  IF v_origem = 'vinculo' THEN
    SELECT dl.distribuidor_id, dl.usuario_id, dl.cnpj, dl.telefone, dl.nome_loja,
           dl.razao_social, dl.nome_fantasia, dl.status
      INTO v_empresa, v_usuario, v_cnpj, v_telefone, v_nome, v_razao, v_fantasia, v_atual
      FROM public.distribuidor_lojistas dl
     WHERE dl.id = p_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Vinculo nao encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.loja_pode_gerenciar_lojistas(v_empresa) THEN
      RAISE EXCEPTION 'Voce nao tem permissao para gerenciar os lojistas desta distribuidora.'
        USING ERRCODE = '42501';
    END IF;

    v_status_vinc := CASE WHEN v_status = 'recusado' THEN 'bloqueado' ELSE v_status END;

    UPDATE public.distribuidor_lojistas
       SET status = v_status_vinc,
           updated_at = now()
     WHERE id = p_id;

    IF v_cnpj IS NOT NULL THEN
      IF v_status_vinc = 'aprovado' THEN
        -- A aprovação é DA EMPRESA (CNPJ): os outros pedidos PENDENTES do
        -- mesmo CNPJ são liberados junto (o bloqueio explícito de um lojista
        -- nunca é desfeito aqui).
        UPDATE public.distribuidor_lojistas dl
           SET status = 'aprovado',
               updated_at = now()
         WHERE dl.distribuidor_id = v_empresa
           AND dl.cnpj = v_cnpj
           AND dl.id <> p_id
           AND dl.status = 'pendente';

        -- ESPELHO por CNPJ (criado na aprovação).
        v_contato := COALESCE(NULLIF(btrim(v_fantasia), ''), NULLIF(btrim(v_razao), ''),
                               NULLIF(btrim(v_nome), ''), 'Lojista');

        SELECT COALESCE(NULLIF(btrim(pr.email), ''), '') INTO v_email
          FROM public.profiles pr
         WHERE pr.id = v_usuario;

        IF v_email = '' THEN
          SELECT COALESCE(NULLIF(btrim(au.email), ''), '') INTO v_email
            FROM auth.users au
           WHERE au.id = v_usuario;
        END IF;

        INSERT INTO public.acessos_loja (
          empresa_id, user_id, cnpj, razao_social, nome_contato, email, telefone,
          status, criado_em, analisado_em, analisado_por
        )
        VALUES (
          v_empresa, v_usuario, v_cnpj,
          NULLIF(btrim(COALESCE(v_razao, '')), ''),
          v_contato, v_email, NULLIF(btrim(COALESCE(v_telefone, '')), ''),
          'aprovado', now(), now(), auth.uid()
        )
        ON CONFLICT (empresa_id, cnpj) DO UPDATE
           SET status = 'aprovado',
               user_id = EXCLUDED.user_id,
               razao_social = EXCLUDED.razao_social,
               nome_contato = EXCLUDED.nome_contato,
               email = EXCLUDED.email,
               telefone = EXCLUDED.telefone,
               analisado_em = now(),
               analisado_por = auth.uid();

        -- Vínculo usuário ↔ CNPJ (base da liberação de preço por CNPJ):
        -- o lojista aprovado e os demais lojistas liberados do mesmo CNPJ.
        INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
        VALUES (v_empresa, v_cnpj, v_usuario)
        ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;

        INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
        SELECT v_empresa, v_cnpj, dl.usuario_id
          FROM public.distribuidor_lojistas dl
         WHERE dl.distribuidor_id = v_empresa
           AND dl.cnpj = v_cnpj
           AND dl.status = 'aprovado'
           AND dl.usuario_id IS NOT NULL
        ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
      ELSIF v_status_vinc = 'bloqueado' THEN
        -- Suspensão do lojista: remove o vínculo usuário↔CNPJ e desliga o
        -- espelho quando ele apontava para este lojista (a aprovação do CNPJ
        -- é mantida para os demais lojistas da empresa).
        DELETE FROM public.acessos_loja_cnpj_links l
         WHERE l.empresa_id = v_empresa
           AND l.cnpj = v_cnpj
           AND l.user_id = v_usuario;

        UPDATE public.acessos_loja a
           SET user_id = NULL
         WHERE a.empresa_id = v_empresa
           AND a.cnpj = v_cnpj
           AND a.user_id = v_usuario;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'status', v_status_vinc,
      'status_anterior', v_atual,
      'origem', 'vinculo'
    );
  ELSIF v_origem = 'cnpj' THEN
    -- Pedido legado (existente em `acessos_loja`): a decisão continua
    -- valendo e é espelhada no vínculo do lojista (fonte única da aba
    -- "Lojistas").
    SELECT a.empresa_id, a.user_id, a.cnpj, a.telefone, a.razao_social, a.nome_contato, a.status
      INTO v_empresa, v_usuario, v_cnpj, v_telefone, v_razao, v_fantasia, v_atual
      FROM public.acessos_loja a
     WHERE a.id = p_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Solicitacao nao encontrada.' USING ERRCODE = 'P0002';
    END IF;

    IF NOT public.loja_pode_gerenciar_acessos(v_empresa) THEN
      RAISE EXCEPTION 'Voce nao pode gerenciar as solicitacoes de acesso desta empresa.'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.acessos_loja a
       SET status = v_status,
           analisado_em = now(),
           analisado_por = auth.uid()
     WHERE a.id = p_id;

    IF v_status = 'aprovado' AND v_usuario IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.tables
                    WHERE table_schema = 'public' AND table_name = 'acessos_loja_cnpj_links') THEN
      INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
      VALUES (v_empresa, v_cnpj, v_usuario)
      ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
    END IF;

    -- Espelha a decisão no vínculo do lojista (fonte única da aba
    -- "Lojistas"): cria o vínculo se ainda não existir.
    IF v_usuario IS NOT NULL THEN
      v_status_vinc := CASE WHEN v_status = 'recusado' THEN 'bloqueado' ELSE v_status END;
      v_nome := COALESCE(NULLIF(btrim(v_razao), ''), NULLIF(btrim(v_fantasia), ''), 'Loja sem nome');

      UPDATE public.distribuidor_lojistas dl
         SET status = v_status_vinc,
             updated_at = now()
       WHERE dl.distribuidor_id = v_empresa
         AND dl.usuario_id = v_usuario;

      IF NOT FOUND THEN
        INSERT INTO public.distribuidor_lojistas (
          distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
        )
        VALUES (
          v_empresa, v_usuario, v_nome,
          NULLIF(btrim(COALESCE(v_razao, '')), ''),
          NULLIF(btrim(COALESCE(v_fantasia, '')), ''),
          v_cnpj, v_telefone, v_status_vinc
        )
        ON CONFLICT (distribuidor_id, usuario_id) DO NOTHING;
      END IF;

      -- Aprovação por CNPJ: libera também os outros pedidos pendentes da
      -- mesma empresa.
      IF v_status = 'aprovado' AND v_cnpj IS NOT NULL THEN
        UPDATE public.distribuidor_lojistas dl
           SET status = 'aprovado',
               updated_at = now()
         WHERE dl.distribuidor_id = v_empresa
           AND dl.cnpj = v_cnpj
           AND dl.status = 'pendente';

        INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
        SELECT v_empresa, v_cnpj, dl.usuario_id
          FROM public.distribuidor_lojistas dl
         WHERE dl.distribuidor_id = v_empresa
           AND dl.cnpj = v_cnpj
           AND dl.status = 'aprovado'
           AND dl.usuario_id IS NOT NULL
        ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'status', v_status,
      'status_anterior', v_atual,
      'origem', 'cnpj'
    );
  ELSE
    RAISE EXCEPTION 'Origem invalida: use vinculo ou cnpj.' USING ERRCODE = '22023';
  END IF;
END;
$function$;


-- ----------------------------------------------------------------------------
-- 2) PEDIDO DE ACESSO (loja com PREÇOS privados) — nasce no VÍNCULO
--
-- `acessos_loja` deixa de receber pedidos: ela só guarda o espelho do CNPJ
-- aprovado (criado na aprovação). O pedido nasce em `distribuidor_lojistas`.
-- ----------------------------------------------------------------------------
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
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid         uuid := auth.uid();
  v_cnpj        text;
  v_status      text;
  v_existe      boolean := false;
  v_vinc_id     uuid;
  v_vinc_status text;
  v_nome        text;
  v_razao       text;
  v_fantasia    text;
  v_telefone    text;
  v_criado      boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF p_empresa_id IS NULL THEN
    RAISE EXCEPTION 'Informe a empresa.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_empresa_id) THEN
    RAISE EXCEPTION 'Empresa nao encontrada.' USING ERRCODE = 'P0002';
  END IF;

  v_cnpj := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');

  IF length(v_cnpj) <> 14 THEN
    RAISE EXCEPTION 'CNPJ invalido.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.loja_cnpj_valido(v_cnpj) THEN
    RAISE EXCEPTION 'CNPJ invalido.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_nome_contato), '') = '' THEN
    RAISE EXCEPTION 'Informe o nome do contato.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(btrim(p_email), '') = '' THEN
    RAISE EXCEPTION 'Informe o e-mail.' USING ERRCODE = '22023';
  END IF;

  v_razao    := NULLIF(btrim(COALESCE(p_razao_social, '')), '');
  v_fantasia := NULLIF(btrim(COALESCE(p_nome_contato, '')), '');
  v_nome     := COALESCE(v_fantasia, v_razao, 'Loja');
  v_telefone := NULLIF(btrim(COALESCE(p_telefone, '')), '');

  -- Vínculo atual do solicitante com a distribuidora.
  SELECT dl.id, dl.status INTO v_vinc_id, v_vinc_status
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id
     AND dl.usuario_id = v_uid
   LIMIT 1;

  -- Lojista suspenso: ele não se reativa sozinho.
  IF v_vinc_status = 'bloqueado' THEN
    RETURN jsonb_build_object(
      'status', 'bloqueado',
      'criado', false,
      'mensagem', 'Seu acesso a esta distribuidora esta suspenso.'
    );
  END IF;

  -- O CNPJ já está aprovado nesta distribuidora? (espelho criado na
  -- aprovação ou pedido legado já aprovado).
  SELECT a.status INTO v_status
    FROM public.acessos_loja a
   WHERE a.empresa_id = p_empresa_id
     AND a.cnpj = v_cnpj
   LIMIT 1;

  v_existe := (v_status IS NOT NULL);

  IF v_existe AND v_status = 'aprovado' THEN
    INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
    VALUES (p_empresa_id, v_cnpj, v_uid)
    ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;

    IF v_vinc_id IS NULL THEN
      INSERT INTO public.distribuidor_lojistas (
        distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
      )
      VALUES (
        p_empresa_id, v_uid, v_nome, v_razao, v_fantasia, v_cnpj, v_telefone, 'aprovado'
      )
      ON CONFLICT (distribuidor_id, usuario_id) DO NOTHING;
    ELSE
      UPDATE public.distribuidor_lojistas
         SET nome_loja = v_nome,
             razao_social = COALESCE(v_razao, razao_social),
             nome_fantasia = COALESCE(v_fantasia, nome_fantasia),
             cnpj = v_cnpj,
             telefone = COALESCE(v_telefone, telefone),
             status = 'aprovado',
             updated_at = now()
       WHERE id = v_vinc_id;
    END IF;

    RETURN jsonb_build_object(
      'status', 'aprovado',
      'criado', false,
      'mensagem', 'Acesso liberado: este CNPJ ja esta aprovado nesta distribuidora.'
    );
  END IF;

  IF v_existe AND v_status IN ('recusado', 'bloqueado') THEN
    RETURN jsonb_build_object(
      'status', v_status,
      'criado', false,
      'mensagem', 'Este CNPJ nao possui acesso aprovado nesta distribuidora.'
    );
  END IF;

  -- O pedido nasce (sempre) no vínculo do lojista.
  IF v_vinc_id IS NULL THEN
    INSERT INTO public.distribuidor_lojistas (
      distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
    )
    VALUES (
      p_empresa_id, v_uid, v_nome, v_razao, v_fantasia, v_cnpj, v_telefone, 'pendente'
    )
    ON CONFLICT (distribuidor_id, usuario_id) DO NOTHING;
    v_criado := true;
  ELSE
    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           razao_social = COALESCE(v_razao, razao_social),
           nome_fantasia = COALESCE(v_fantasia, nome_fantasia),
           cnpj = v_cnpj,
           telefone = COALESCE(v_telefone, telefone),
           status = 'pendente',
           updated_at = now()
     WHERE id = v_vinc_id;
  END IF;

  RETURN jsonb_build_object(
    'status', 'pendente',
    'criado', v_criado,
    'mensagem', 'Solicitacao enviada! A distribuidora ira analisar seu cadastro.'
  );
END;
$function$;


-- ----------------------------------------------------------------------------
-- 3) LIBERAÇÃO DE PREÇO — o bloqueio do lojista sempre vence
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.loja_preco_visivel(p_empresa_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_vis       text;
  v_show      boolean;
  v_tipo      text;
  v_acesso    boolean := false;
  v_novo      boolean := false;
  v_bloqueado boolean := false;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT c.visibilidade_precos, c.show_prices, c.store_type
    INTO v_vis, v_show, v_tipo
    FROM public.companies c
   WHERE c.id = p_empresa_id;

  v_vis := COALESCE(v_vis, 'publica');
  v_show := COALESCE(v_show, true);
  v_tipo := COALESCE(v_tipo, 'public');

  IF COALESCE(auth.role(), 'service_role') = 'service_role' THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_empresa_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'aprovado'
         )
    INTO v_novo;

  SELECT EXISTS (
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
    INTO v_acesso;

  -- Lojista suspenso nesta distribuidora: o acesso é revogado.
  SELECT EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_empresa_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'bloqueado'
         )
    INTO v_bloqueado;

  v_novo := COALESCE(v_novo, false);
  v_acesso := COALESCE(v_acesso, false);
  v_bloqueado := COALESCE(v_bloqueado, false);

  IF public.loja_pode_gerenciar_lojistas(p_empresa_id) THEN
    RETURN true;
  END IF;
  IF COALESCE(public.is_member_of(p_empresa_id), false) THEN
    RETURN true;
  END IF;

  IF v_bloqueado THEN
    RETURN false;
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
END;
$function$;


CREATE OR REPLACE FUNCTION public.loja_preco_liberado(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
           (SELECT p.role::text = 'admin' FROM public.profiles p WHERE p.id = auth.uid()),
           false)
      OR public.is_member_of(p_empresa_id)
      OR (
         NOT EXISTS (
           SELECT 1
             FROM public.distribuidor_lojistas dl
            WHERE dl.distribuidor_id = p_empresa_id
              AND dl.usuario_id = auth.uid()
              AND dl.status = 'bloqueado'
         )
         AND (
           EXISTS (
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
           )
         )
      );
$function$;


GRANT EXECUTE ON FUNCTION public.loja_decidir_solicitacao(text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_acesso(uuid, text, text, text, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_preco_visivel(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_preco_liberado(uuid) TO authenticated, service_role;
