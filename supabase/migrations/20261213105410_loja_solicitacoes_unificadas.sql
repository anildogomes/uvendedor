CREATE OR REPLACE FUNCTION public.loja_listar_solicitacoes_unificadas(
  p_empresa_id uuid,
  p_status text DEFAULT NULL::text,
  p_busca text DEFAULT NULL::text
)
RETURNS TABLE(
  id uuid,
  origem text,
  usuario_id uuid,
  nome_loja text,
  razao_social text,
  nome_fantasia text,
  cnpj text,
  telefone text,
  status text,
  status_bruto text,
  criado_em timestamp with time zone,
  usuario_nome text,
  usuario_email text,
  total_count bigint
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_status text := lower(btrim(COALESCE(p_status, '')));
  v_busca  text := lower(btrim(COALESCE(p_busca, '')));
  v_tem_legado boolean := EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'acessos_loja'
  );
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'E necessario estar autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.loja_pode_gerenciar_lojistas(p_empresa_id)
          OR public.loja_pode_gerenciar_acessos(p_empresa_id)) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para gerenciar as solicitacoes desta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  IF v_tem_legado THEN
    RETURN QUERY
    WITH base AS (
      SELECT dl.id,
             'vinculo'::text AS origem,
             dl.usuario_id,
             dl.nome_loja,
             dl.razao_social,
             dl.nome_fantasia,
             dl.cnpj,
             dl.telefone,
             dl.status AS status,
             dl.status AS status_bruto,
             dl.created_at AS criado_em,
             pr.name AS usuario_nome,
             pr.email AS usuario_email
        FROM public.distribuidor_lojistas dl
        LEFT JOIN public.profiles pr ON pr.id = dl.usuario_id
       WHERE dl.distribuidor_id = p_empresa_id
      UNION ALL
      SELECT a.id,
             'cnpj'::text AS origem,
             a.user_id,
             COALESCE(NULLIF(btrim(a.razao_social), ''), NULLIF(btrim(a.nome_contato), ''), 'Loja sem nome'),
             a.razao_social,
             a.nome_contato,
             a.cnpj,
             a.telefone,
             CASE WHEN a.status = 'recusado' THEN 'bloqueado' ELSE a.status END,
             a.status,
             a.criado_em,
             pr.name,
             pr.email
        FROM public.acessos_loja a
        LEFT JOIN public.profiles pr ON pr.id = a.user_id
       WHERE a.empresa_id = p_empresa_id
         AND NOT EXISTS (
              SELECT 1 FROM public.distribuidor_lojistas dl
               WHERE dl.distribuidor_id = a.empresa_id
                 AND ((dl.cnpj IS NOT NULL AND dl.cnpj = a.cnpj)
                   OR (a.user_id IS NOT NULL AND dl.usuario_id = a.user_id))
         )
    )
    SELECT b.id, b.origem, b.usuario_id, b.nome_loja, b.razao_social, b.nome_fantasia, b.cnpj,
           b.telefone, b.status, b.status_bruto, b.criado_em, b.usuario_nome, b.usuario_email,
           count(*) OVER ()::bigint
      FROM base b
     WHERE (v_status = '' OR b.status = v_status)
       AND (
             v_busca = ''
          OR COALESCE(b.nome_loja, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.razao_social, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.nome_fantasia, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.cnpj, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.telefone, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.usuario_nome, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.usuario_email, '') ILIKE '%' || v_busca || '%'
       )
     ORDER BY CASE b.status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
              b.criado_em DESC;
  ELSE
    RETURN QUERY
    WITH base AS (
      SELECT dl.id,
             'vinculo'::text AS origem,
             dl.usuario_id,
             dl.nome_loja,
             dl.razao_social,
             dl.nome_fantasia,
             dl.cnpj,
             dl.telefone,
             dl.status AS status,
             dl.status AS status_bruto,
             dl.created_at AS criado_em,
             pr.name AS usuario_nome,
             pr.email AS usuario_email
        FROM public.distribuidor_lojistas dl
        LEFT JOIN public.profiles pr ON pr.id = dl.usuario_id
       WHERE dl.distribuidor_id = p_empresa_id
    )
    SELECT b.id, b.origem, b.usuario_id, b.nome_loja, b.razao_social, b.nome_fantasia, b.cnpj,
           b.telefone, b.status, b.status_bruto, b.criado_em, b.usuario_nome, b.usuario_email,
           count(*) OVER ()::bigint
      FROM base b
     WHERE (v_status = '' OR b.status = v_status)
       AND (
             v_busca = ''
          OR COALESCE(b.nome_loja, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.razao_social, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.nome_fantasia, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.cnpj, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.telefone, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.usuario_nome, '') ILIKE '%' || v_busca || '%'
          OR COALESCE(b.usuario_email, '') ILIKE '%' || v_busca || '%'
       )
     ORDER BY CASE b.status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
              b.criado_em DESC;
  END IF;
END;
$function$;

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

    -- Sincroniza a fila legada por CNPJ (mesmo pedido, outra tabela): o
    -- preco deve ser liberado nas DUAS trilhas de aprovacao.
    IF EXISTS (SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name = 'acessos_loja')
       AND v_cnpj IS NOT NULL THEN
      UPDATE public.acessos_loja a
         SET status = v_status,
             analisado_em = now(),
             analisado_por = auth.uid()
       WHERE a.empresa_id = v_empresa
         AND a.cnpj = v_cnpj;

      IF v_status = 'aprovado' AND v_usuario IS NOT NULL
         AND EXISTS (SELECT 1 FROM information_schema.tables
                      WHERE table_schema = 'public' AND table_name = 'acessos_loja_cnpj_links') THEN
        INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
        VALUES (v_empresa, v_cnpj, v_usuario)
        ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'status', v_status_vinc,
      'status_anterior', v_atual,
      'origem', 'vinculo'
    );
  ELSIF v_origem = 'cnpj' THEN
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

    -- Espelha a decisao no vinculo do lojista (fonte unica da aba
    -- "Lojistas"): cria o vinculo se ainda nao existir.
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

CREATE OR REPLACE FUNCTION public.loja_contar_solicitacoes_pendentes(p_empresa_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_total integer := 0;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT (public.loja_pode_gerenciar_lojistas(p_empresa_id)
          OR public.loja_pode_gerenciar_acessos(p_empresa_id)) THEN
    RETURN 0;
  END IF;

  SELECT count(*) INTO v_total
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id
     AND dl.status = 'pendente';

  IF EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'acessos_loja') THEN
    SELECT count(*) INTO v_total
      FROM public.acessos_loja a
     WHERE a.empresa_id = p_empresa_id
       AND a.status = 'pendente'
       AND NOT EXISTS (
            SELECT 1 FROM public.distribuidor_lojistas dl
             WHERE dl.distribuidor_id = a.empresa_id
               AND ((dl.cnpj IS NOT NULL AND dl.cnpj = a.cnpj)
                 OR (a.user_id IS NOT NULL AND dl.usuario_id = a.user_id))
       );
    v_total := v_total + COALESCE((
      SELECT count(*)
        FROM public.distribuidor_lojistas dl
       WHERE dl.distribuidor_id = p_empresa_id
         AND dl.status = 'pendente'
    ), 0);
  END IF;

  RETURN COALESCE(v_total, 0);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.loja_listar_solicitacoes_unificadas(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_decidir_solicitacao(text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_contar_solicitacoes_pendentes(uuid) TO authenticated, service_role;
