-- Índices para busca e filtros do catálogo (CRM e loja virtual).
-- Reduzem o egress ao permitir que o banco filtre e pagine sem varrer a tabela toda.

create index if not exists idx_products_company on public.products (company_id);
create index if not exists idx_products_company_hidden on public.products (company_id, hidden);
create index if not exists idx_products_company_stock on public.products (company_id, stock);
create index if not exists idx_products_company_name on public.products (company_id, name);
create index if not exists idx_products_company_brand on public.products (company_id, brand);
create index if not exists idx_products_company_category on public.products (company_id, category);
create index if not exists idx_products_company_sku on public.products (company_id, sku);

create index if not exists idx_category_assignments_company_category
  on public.product_category_assignments (company_id, category_id);
create index if not exists idx_category_assignments_company_product
  on public.product_category_assignments (company_id, product_id);
