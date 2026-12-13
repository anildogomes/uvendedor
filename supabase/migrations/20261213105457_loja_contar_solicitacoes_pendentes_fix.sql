CREATE OR REPLACE FUNCTION public.loja_contar_solicitacoes_pendentes(p_empresa_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_vinculos integer := 0;
  v_legado   integer := 0;
BEGIN
  IF p_empresa_id IS NULL THEN
    RETURN 0;
  END IF;

  IF NOT (public.loja_pode_gerenciar_lojistas(p_empresa_id)
          OR public.loja_pode_gerenciar_acessos(p_empresa_id)) THEN
    RETURN 0;
  END IF;

  SELECT count(*) INTO v_vinculos
    FROM public.distribuidor_lojistas dl
   WHERE dl.distribuidor_id = p_empresa_id
     AND dl.status = 'pendente';

  IF EXISTS (SELECT 1 FROM information_schema.tables
              WHERE table_schema = 'public' AND table_name = 'acessos_loja') THEN
    SELECT count(*) INTO v_legado
      FROM public.acessos_loja a
     WHERE a.empresa_id = p_empresa_id
       AND a.status = 'pendente'
       AND NOT EXISTS (
            SELECT 1 FROM public.distribuidor_lojistas dl
             WHERE dl.distribuidor_id = a.empresa_id
               AND ((dl.cnpj IS NOT NULL AND dl.cnpj = a.cnpj)
                 OR (a.user_id IS NOT NULL AND dl.usuario_id = a.user_id))
       );
  END IF;

  RETURN COALESCE(v_vinculos, 0) + COALESCE(v_legado, 0);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.loja_contar_solicitacoes_pendentes(uuid) TO authenticated, service_role;
