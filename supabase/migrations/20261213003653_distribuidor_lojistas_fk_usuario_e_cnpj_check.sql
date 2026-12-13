ALTER TABLE public.distribuidor_lojistas
  ADD CONSTRAINT distribuidor_lojistas_usuario_id_fkey
  FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.loja_cnpj_ja_cadastrado(p_cnpj text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.distribuidor_lojistas dl
     WHERE dl.cnpj = regexp_replace(COALESCE(p_cnpj, ''), '\D', '', 'g')
       AND dl.cnpj IS NOT NULL
  );
$function$;

GRANT EXECUTE ON FUNCTION public.loja_cnpj_ja_cadastrado(text) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.loja_cnpj_ja_cadastrado(text) IS
  'Indica se o CNPJ informado ja possui vinculo de lojista no sistema (qualquer distribuidora). Usado pelo modal white-label da loja virtual.';
