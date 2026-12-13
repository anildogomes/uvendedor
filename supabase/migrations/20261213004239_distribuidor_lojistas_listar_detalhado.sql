CREATE OR REPLACE FUNCTION public.loja_listar_lojistas_detalhado(
  p_distribuidor_id uuid,
  p_status text DEFAULT NULL::text,
  p_busca text DEFAULT NULL::text
)
RETURNS TABLE(
  id uuid,
  usuario_id uuid,
  nome_loja text,
  razao_social text,
  nome_fantasia text,
  cnpj text,
  telefone text,
  status text,
  created_at timestamp with time zone,
  updated_at timestamp with time zone,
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
         dl.razao_social,
         dl.nome_fantasia,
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
        OR COALESCE(dl.razao_social, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.nome_fantasia, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.cnpj, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(dl.telefone, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.name, '') ILIKE '%' || v_busca || '%'
        OR COALESCE(pr.email, '') ILIKE '%' || v_busca || '%'
     )
   ORDER BY CASE dl.status WHEN 'pendente' THEN 0 WHEN 'aprovado' THEN 1 ELSE 2 END,
            dl.updated_at DESC;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.loja_listar_lojistas_detalhado(uuid, text, text) TO authenticated, service_role;
