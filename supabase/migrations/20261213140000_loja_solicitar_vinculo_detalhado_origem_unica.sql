-- ORIGEM ÚNICA (continuação): o pedido do lojista nasce apenas em
-- `distribuidor_lojistas`. A fila legada `acessos_loja` guarda somente o
-- espelho do CNPJ aprovado, criado no momento da aprovação.
--
-- Esta função trata o caminho COM sessão (lojista já autenticado):
--  - grava/atualiza o vínculo como `pendente`;
--  - se o CNPJ informado JÁ tem espelho aprovado nesta distribuidora,
--    o vínculo nasce `aprovado` e o link usuário↔CNPJ é criado;
--  - vínculo já `aprovado`/`bloqueado` é devolvido como está (um lojista
--    bloqueado não é reativado por um novo pedido).

CREATE OR REPLACE FUNCTION public.loja_solicitar_vinculo_detalhado(
  p_distribuidor_id uuid,
  p_nome_loja text,
  p_razao_social text,
  p_nome_fantasia text,
  p_cnpj text,
  p_telefone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existente text;
  v_empresa   uuid;
  v_vinc_id   uuid;
  v_nome      text := btrim(COALESCE(p_nome_loja, ''));
  v_fantasia  text := btrim(COALESCE(p_nome_fantasia, ''));
  v_razao     text := btrim(COALESCE(p_razao_social, ''));
  v_cnpj      text := regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g');
  v_telefone  text := btrim(COALESCE(p_telefone, ''));
  v_espelho   text;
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

  SELECT dl.id, dl.status INTO v_vinc_id, v_existente
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_distribuidor_id
     AND dl.usuario_id = auth.uid()
   LIMIT 1;

  IF v_existente IS NOT NULL THEN
    IF v_existente IN ('aprovado', 'bloqueado') THEN
      RETURN jsonb_build_object('status', v_existente, 'criado', false);
    END IF;
  END IF;

  -- ORIGEM UNICA: o pedido nasce (ou e atualizado) no vinculo do lojista.
  IF v_vinc_id IS NULL THEN
    INSERT INTO public.distribuidor_lojistas (
      distribuidor_id, usuario_id, nome_loja, razao_social, nome_fantasia, cnpj, telefone, status
    )
    VALUES (
      p_distribuidor_id, auth.uid(), v_nome, NULLIF(v_razao, ''), NULLIF(v_fantasia, ''),
      NULLIF(v_cnpj, ''), NULLIF(v_telefone, ''), 'pendente'
    );
  ELSE
    UPDATE public.distribuidor_lojistas
       SET nome_loja = v_nome,
           razao_social = NULLIF(v_razao, ''),
           nome_fantasia = NULLIF(v_fantasia, ''),
           cnpj = NULLIF(v_cnpj, ''),
           telefone = NULLIF(v_telefone, ''),
           status = 'pendente',
           updated_at = now()
     WHERE distribuidor_id = p_distribuidor_id
       AND usuario_id = auth.uid();
  END IF;

  -- CNPJ ja aprovado nesta distribuidora (espelho criado na aprovacao):
  -- o lojista entra direto como aprovado.
  IF v_cnpj <> '' THEN
    SELECT a.status INTO v_espelho
      FROM public.acessos_loja a
     WHERE a.empresa_id = p_distribuidor_id
       AND a.cnpj = v_cnpj
     LIMIT 1;

    IF v_espelho = 'aprovado' THEN
      UPDATE public.distribuidor_lojistas
         SET status = 'aprovado',
             updated_at = now()
       WHERE distribuidor_id = p_distribuidor_id
         AND usuario_id = auth.uid();

      INSERT INTO public.acessos_loja_cnpj_links (empresa_id, cnpj, user_id)
      VALUES (p_distribuidor_id, v_cnpj, auth.uid())
      ON CONFLICT (empresa_id, cnpj, user_id) DO NOTHING;

      RETURN jsonb_build_object('status', 'aprovado', 'criado', false);
    END IF;
  END IF;

  RETURN jsonb_build_object('status', 'pendente', 'criado', v_vinc_id IS NULL);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.loja_solicitar_vinculo_detalhado(uuid, text, text, text, text, text) TO authenticated, service_role;
