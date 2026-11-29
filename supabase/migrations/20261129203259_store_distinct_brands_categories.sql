-- Funções otimizadas para listar marcas e categorias sem repetir uma linha por produto.
-- SECURITY INVOKER: as políticas RLS de products continuam valendo (isolamento por empresa).

CREATE OR REPLACE FUNCTION public.store_distinct_brands(p_company_id uuid)
RETURNS TABLE (brand text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT p.brand
  FROM public.products p
  WHERE p.company_id = p_company_id
    AND p.brand IS NOT NULL
    AND btrim(p.brand) <> ''
  ORDER BY 1;
$$;

CREATE OR REPLACE FUNCTION public.store_distinct_categories(p_company_id uuid)
RETURNS TABLE (category text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT DISTINCT p.category
  FROM public.products p
  WHERE p.company_id = p_company_id
    AND p.category IS NOT NULL
    AND btrim(p.category) <> ''
  ORDER BY 1;
$$;

REVOKE ALL ON FUNCTION public.store_distinct_brands(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.store_distinct_categories(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_distinct_brands(uuid) TO authenticated, anon;
GRANT EXECUTE ON FUNCTION public.store_distinct_categories(uuid) TO authenticated, anon;
