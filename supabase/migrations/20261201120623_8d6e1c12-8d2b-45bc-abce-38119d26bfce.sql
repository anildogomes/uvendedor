-- 1) Auditoria: somente dono da empresa ou admin da plataforma.
CREATE OR REPLACE FUNCTION public.read_audit_log(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, user_name text, action text, entity_type text, entity_id uuid, entity_name text, metadata jsonb, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_user_id uuid;
    v_company_id uuid;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    SELECT m.company_id INTO v_company_id
    FROM memberships m
    WHERE m.user_id = v_user_id
      AND m.status = 'ACTIVE'
      AND (m.role = 'OWNER' OR public.has_role(v_user_id, 'admin'))
    ORDER BY m.created_at
    LIMIT 1;

    IF v_company_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT a.id, a.user_name, a.action, a.entity_type, a.entity_id, a.entity_name, a.metadata, a.created_at
    FROM audit_log a
    WHERE a.company_id = v_company_id
    ORDER BY a.created_at DESC
    LIMIT LEAST(GREATEST(p_limit, 1), 500)
    OFFSET GREATEST(p_offset, 0);
END;
$function$;

-- 2) Convites revogados não expõem mais dados.
CREATE OR REPLACE FUNCTION public.get_invite_by_token(_token text)
 RETURNS TABLE(id uuid, email text, role membership_role, company_id uuid, status text, expires_at timestamp with time zone, company_name text, company_slug text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT i.id, i.email, i.role, i.company_id, i.status::text, i.expires_at,
         c.name, c.slug
  FROM public.invites i
  LEFT JOIN public.companies c ON c.id = i.company_id
  WHERE i.token = _token
    AND i.status <> 'REVOKED'
  LIMIT 1;
$function$;

-- 3) Valor de compra: fora das views de descoberta.
DROP VIEW public.crm_categorized_products;
DROP VIEW public.visible_products;

CREATE VIEW public.visible_products AS
 SELECT p.id, p.company_id, p.name, p.brand, p.category, p.description, p.sku, p.stock, p.price,
        p.created_at, p.updated_at, p.image_url, p.hidden, p.source_product_id, p.resale_margin,
        p.internal_code, p.image_thumbnail_url
   FROM public.products p
  WHERE p.hidden = false
    AND NOT EXISTS (
      SELECT 1 FROM public.brand_logos b
      WHERE b.company_id = p.company_id AND b.hidden_from_store = true
        AND public.brand_visibility_key(b.brand_name) = public.brand_visibility_key(p.brand));

CREATE VIEW public.crm_categorized_products AS
 SELECT vp.id, vp.company_id, vp.name, vp.brand, vp.category, vp.description, vp.sku, vp.stock, vp.price,
        vp.created_at, vp.updated_at, vp.image_url, vp.hidden, vp.source_product_id, vp.resale_margin,
        vp.internal_code,
        COALESCE(cat.names, ''::text) AS category_names,
        COALESCE(cat.ids, '{}'::uuid[]) AS category_ids,
        vp.image_thumbnail_url
   FROM public.visible_products vp
   LEFT JOIN LATERAL (
     SELECT string_agg(DISTINCT c.name, ' | '::text) AS names, array_agg(DISTINCT c.id) AS ids
       FROM public.product_category_assignments a
       JOIN public.product_categories c ON c.id = a.category_id
      WHERE a.product_id = vp.id AND a.company_id = vp.company_id) cat ON true;

GRANT SELECT ON public.visible_products TO anon, authenticated;
GRANT ALL ON public.visible_products TO service_role;
GRANT SELECT ON public.crm_categorized_products TO anon, authenticated;
GRANT ALL ON public.crm_categorized_products TO service_role;

-- 4) Valor de compra: leitura direta da coluna bloqueada para visitantes e usuários comuns.
REVOKE SELECT ON public.products FROM anon, authenticated;
GRANT SELECT (id, company_id, name, brand, category, description, sku, stock, price, created_at, updated_at,
              image_url, hidden, source_product_id, resale_margin, internal_code, image_thumbnail_url)
  ON public.products TO anon, authenticated;

-- 5) Consulta protegida do valor de compra (dono, gerente ou admin da plataforma).
CREATE OR REPLACE FUNCTION public.product_costs(_company uuid, _ids uuid[])
 RETURNS TABLE(id uuid, cost_price numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.id, p.cost_price
  FROM public.products p
  WHERE p.company_id = _company
    AND p.id = ANY(_ids[1:500])
    AND (public.has_role(auth.uid(), 'admin')
      OR EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.user_id = auth.uid() AND m.company_id = _company AND m.status = 'ACTIVE'
                   AND (m.role = 'OWNER' OR m.is_manager = true)))
$function$;
REVOKE ALL ON FUNCTION public.product_costs(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.product_costs(uuid, uuid[]) TO authenticated, service_role;