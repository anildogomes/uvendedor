CREATE OR REPLACE FUNCTION public.b2b_relationship_status(p_company_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_status  text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 'none';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RETURN 'none';
  END IF;

  SELECT dc.status::text
    INTO v_status
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile
   LIMIT 1;

  RETURN COALESCE(v_status, 'none');
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_relationship_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_relationship_status(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_relationship_status(uuid) IS
  'Status do vinculo do lojista autenticado com a distribuidora: none | pending | approved | rejected | blocked.';

CREATE OR REPLACE FUNCTION public.b2b_can_view_protected_price(p_company_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = public.b2b_current_customer_profile()
       AND dc.status = 'approved'
  );
$$;

REVOKE ALL ON FUNCTION public.b2b_can_view_protected_price(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_can_view_protected_price(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_effective_price(
  p_company_id uuid,
  p_customer_profile_id uuid,
  p_product_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH rel AS (
    SELECT dc.linked_customer_id
      FROM public.distributor_customers dc
     WHERE dc.company_id = p_company_id
       AND dc.customer_id = p_customer_profile_id
       AND dc.status = 'approved'
  ), lst AS (
    SELECT pl.adjustment_type, pl.adjustment_percent
      FROM public.price_lists pl
     WHERE pl.id = (
             SELECT c.price_list_id
               FROM public.customers c
               JOIN rel r ON r.linked_customer_id = c.id
              LIMIT 1
           )
        OR pl.id = (
             SELECT pl2.id
               FROM public.price_lists pl2
              WHERE pl2.company_id = p_company_id
                AND pl2.is_default = true
              ORDER BY pl2.created_at
              LIMIT 1
           )
     LIMIT 1
  )
  SELECT CASE
           WHEN l.adjustment_type IS NULL THEN p.price
           WHEN upper(l.adjustment_type) = 'INCREASE'
             THEN round(p.price * (1 + abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
           ELSE round(p.price * (1 - abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
         END
    FROM public.products p
    LEFT JOIN lst l ON true
   WHERE p.id = p_product_id
     AND p.company_id = p_company_id;
$$;

REVOKE ALL ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.b2b_effective_price_for_current(
  p_company_id uuid,
  p_product_id uuid
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria para consultar o preco protegido.'
      USING ERRCODE = '42501';
  END IF;

  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado para o usuario autenticado.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.b2b_can_view_protected_price(p_company_id) THEN
    RAISE EXCEPTION 'Acesso nao autorizado a esta distribuidora.'
      USING ERRCODE = '42501';
  END IF;

  RETURN public.b2b_effective_price(p_company_id, v_profile, p_product_id);
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_effective_price_for_current(uuid, uuid) IS
  'Preco efetivo do lojista AUTENTICADO. O perfil vem de auth.uid() (nunca do navegador) e exige vinculo aprovado.';
