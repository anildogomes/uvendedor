-- Etapa 3 — consultas enxutas
-- Agregados do painel (contagens e soma de estoque) calculados no banco, em
-- vez de baixar a lista inteira de produtos para somar no navegador.
-- SECURITY INVOKER: continua respeitando as políticas RLS do usuário logado.

create or replace function public.company_products_overview(_company uuid)
returns table (
  total bigint,
  available bigint,
  with_image bigint,
  with_thumbnail bigint,
  total_stock numeric
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    count(*)::bigint as total,
    count(*) filter (where coalesce(stock, 0) > 0)::bigint as available,
    count(*) filter (where image_url is not null and image_url <> '')::bigint as with_image,
    count(*) filter (where image_thumbnail_url is not null and image_thumbnail_url <> '')::bigint as with_thumbnail,
    coalesce(sum(greatest(coalesce(stock, 0), 0)), 0)::numeric as total_stock
  from public.products
  where company_id = _company
    and coalesce(hidden, false) = false;
$$;

grant execute on function public.company_products_overview(uuid) to authenticated;
