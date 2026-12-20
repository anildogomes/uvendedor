-- Aba Revenda do gerenciador do SaaS: os produtos do catálogo da revenda só
-- existem quando cadastrados manualmente, importados por planilha (xlsx) ou
-- repassados de outra distribuidora. A coluna marca a origem do produto;
-- NULL = produto nativo da distribuidora (não aparece na aba Revenda).

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS revenda_origem text;

COMMENT ON COLUMN public.products.revenda_origem IS
  'Origem do produto criado na aba Revenda do gerenciador do SaaS: manual | importacao | repasse. NULL = produto nativo da distribuidora.';

CREATE INDEX IF NOT EXISTS idx_products_revenda_origem
  ON public.products(company_id) WHERE revenda_origem IS NOT NULL;

GRANT SELECT (revenda_origem) ON public.products TO anon, authenticated;

-- Cópia da view do CRM (crm_categorized_products) com a origem da revenda.
DROP VIEW IF EXISTS public.crm_revenda_products;
CREATE VIEW public.crm_revenda_products WITH (security_invoker=true) AS
 SELECT p.id, p.company_id, p.name, p.brand, p.category, p.description, p.sku, p.stock, p.price,
        p.created_at, p.updated_at, p.image_url, p.hidden, p.source_product_id, p.resale_margin,
        p.internal_code, p.image_thumbnail_url, p.revenda_origem,
        COALESCE(cat.names, ''::text) AS category_names,
        COALESCE(cat.ids, '{}'::uuid[]) AS category_ids
   FROM public.products p
   LEFT JOIN LATERAL (
     SELECT string_agg(DISTINCT c.name, ' | '::text) AS names, array_agg(DISTINCT c.id) AS ids
       FROM public.product_category_assignments a
       JOIN public.product_categories c ON c.id = a.category_id
      WHERE a.product_id = p.id AND a.company_id = p.company_id) cat ON true
  WHERE p.hidden = false;

GRANT SELECT ON public.crm_revenda_products TO authenticated;
GRANT ALL ON public.crm_revenda_products TO service_role;
