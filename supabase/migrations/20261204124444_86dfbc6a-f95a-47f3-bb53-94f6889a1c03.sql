CREATE OR REPLACE FUNCTION public.store_category_facets(_company uuid)
RETURNS TABLE (
  category_id uuid,
  name text,
  parent_id uuid,
  path text,
  "position" integer,
  product_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH RECURSIVE category_tree AS (
    SELECT c.id, c.name, c.parent_id, c.position, c.name::text AS path, 1 AS depth
    FROM public.product_categories c
    JOIN public.companies company ON company.id = c.company_id
    WHERE c.company_id = _company
      AND c.is_active = true
      AND c.parent_id IS NULL
      AND company.store_enabled = true
      AND company.access_blocked = false

    UNION ALL

    SELECT child.id, child.name, child.parent_id, child.position,
      parent.path || ' / ' || child.name, parent.depth + 1
    FROM public.product_categories child
    JOIN category_tree parent ON parent.id = child.parent_id
    WHERE child.company_id = _company
      AND child.is_active = true
  ),
  products_by_category AS (
    SELECT assignment.category_id, COUNT(DISTINCT assignment.product_id) AS product_count
    FROM public.product_category_assignments assignment
    JOIN public.visible_products product
      ON product.id = assignment.product_id
      AND product.company_id = assignment.company_id
    WHERE assignment.company_id = _company
    GROUP BY assignment.category_id
  )
  SELECT tree.id, tree.name, tree.parent_id, tree.path, tree.position,
    COALESCE(counts.product_count, 0)
  FROM category_tree tree
  LEFT JOIN products_by_category counts ON counts.category_id = tree.id
  ORDER BY tree.path;
$$;

CREATE OR REPLACE FUNCTION public.store_product_ids_by_category(_company uuid, _category uuid)
RETURNS TABLE (product_id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH RECURSIVE selected_categories AS (
    SELECT category.id
    FROM public.product_categories category
    JOIN public.companies company ON company.id = category.company_id
    WHERE category.company_id = _company
      AND category.id = _category
      AND category.is_active = true
      AND company.store_enabled = true
      AND company.access_blocked = false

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