-- Integra as categorias cadastradas no CRM à loja virtual pública.
-- As funções são SECURITY DEFINER apenas para atravessar o RLS administrativo das
-- categorias e das atribuições; todos os filtros por company_id permanecem obrigatórios.

CREATE OR REPLACE FUNCTION public.store_category_facets(_company uuid)
RETURNS TABLE (
  category_id uuid,
  name text,
  parent_id uuid,
  path text,
  position integer,
  product_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE category_tree AS (
    SELECT
      c.id,
      c.name,
      c.parent_id,
      c.position,
      c.name::text AS path,
      1 AS depth
    FROM public.product_categories c
    WHERE c.company_id = _company
      AND c.is_active = true
      AND c.parent_id IS NULL

    UNION ALL

    SELECT
      child.id,
      child.name,
      child.parent_id,
      parent.path || ' / ' || child.name,
      child.position,
      parent.depth + 1
    FROM public.product_categories child
    JOIN category_tree parent ON parent.id = child.parent_id
    WHERE child.company_id = _company
      AND child.is_active = true
  ),
  products_by_category AS (
    SELECT
      assignment.category_id,
      COUNT(DISTINCT assignment.product_id) AS product_count
    FROM public.product_category_assignments assignment
    JOIN public.visible_products product
      ON product.id = assignment.product_id
      AND product.company_id = assignment.company_id
    WHERE assignment.company_id = _company
    GROUP BY assignment.category_id
  )
  SELECT
    tree.id,
    tree.name,
    tree.parent_id,
    tree.path,
    tree.position,
    COALESCE(counts.product_count, 0)
  FROM category_tree tree
  LEFT JOIN products_by_category counts ON counts.category_id = tree.id
  ORDER BY tree.path;
$$;

CREATE OR REPLACE FUNCTION public.store_product_ids_by_category(_company uuid, _category uuid)
RETURNS TABLE (product_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH RECURSIVE selected_categories AS (
    SELECT id
    FROM public.product_categories
    WHERE company_id = _company
      AND id = _category
      AND is_active = true

    UNION ALL

    SELECT child.id
    FROM public.product_categories child
    JOIN selected_categories parent ON child.parent_id = parent.id
    WHERE child.company_id = _company
      AND child.is_active = true
  )
  SELECT DISTINCT assignment.product_id
  FROM public.product_category_assignments assignment
  JOIN selected_categories selected ON selected.id = assignment.category_id
  JOIN public.visible_products product
    ON product.id = assignment.product_id
    AND product.company_id = assignment.company_id
  WHERE assignment.company_id = _company
  ORDER BY assignment.product_id;
$$;

REVOKE ALL ON FUNCTION public.store_category_facets(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.store_product_ids_by_category(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.store_category_facets(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.store_product_ids_by_category(uuid, uuid) TO anon, authenticated, service_role;
