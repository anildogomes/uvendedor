-- Visão por distribuidora para o administrador do SaaS (somente leitura).
-- Agrega no banco: usuários, lojistas, produtos (com/sem miniatura), espaço no
-- Storage (último retrato de company_usage_daily), banco estimado e egress 30d.
-- Precisa ficar mais rapida que baixar listas no navegador; executa só para service_role.

create or replace function public.admin_company_overview()
returns table (
  company_id uuid,
  name text,
  slug text,
  plan text,
  access_blocked boolean,
  created_at timestamptz,
  users_count bigint,
  active_users_count bigint,
  lojistas_count bigint,
  products_total bigint,
  products_with_image bigint,
  products_without_thumbnail bigint,
  storage_bytes bigint,
  storage_files bigint,
  snapshots_bytes bigint,
  database_bytes_estimated bigint,
  traffic_days integer,
  browser_egress_bytes_30d bigint,
  server_egress_bytes_30d bigint,
  image_views_30d bigint,
  last_usage_date date,
  last_collected_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  with latest as (
    select distinct on (company_id) company_id, metric_date, storage_bytes,
           storage_files_count, storage_by_bucket, database_bytes_estimated, collected_at
    from public.company_usage_daily
    order by company_id, metric_date desc
  ),
  traffic as (
    select company_id,
      count(*) filter (
        where coalesce(image_views, 0) > 0 or coalesce(browser_requests, 0) > 0
           or coalesce(server_requests, 0) > 0 or coalesce(server_egress_bytes, 0) > 0
      )::integer as traffic_days,
      coalesce(sum(coalesce(browser_egress_bytes_estimated, 0)), 0)::bigint as browser_egress_bytes_30d,
      coalesce(sum(coalesce(server_egress_bytes, 0)), 0)::bigint as server_egress_bytes_30d,
      coalesce(sum(coalesce(image_views, 0)), 0)::bigint as image_views_30d
    from public.company_usage_daily
    where metric_date >= current_date - 30
    group by company_id
  ),
  membros as (
    select company_id,
      count(*)::bigint as users_count,
      count(*) filter (where status = 'ACTIVE')::bigint as active_users_count
    from public.memberships
    group by company_id
  )
  select
    c.id as company_id,
    c.name,
    c.slug,
    c.plan::text as plan,
    coalesce(c.access_blocked, false) as access_blocked,
    c.created_at,
    coalesce(m.users_count, 0) as users_count,
    coalesce(m.active_users_count, 0) as active_users_count,
    (select count(*) from public.distribuidor_lojistas d where d.distribuidor_id = c.id) as lojistas_count,
    coalesce(prod.total, 0) as products_total,
    coalesce(prod.with_image, 0) as products_with_image,
    coalesce(prod.without_thumbnail, 0) as products_without_thumbnail,
    coalesce(l.storage_bytes, 0)::bigint as storage_bytes,
    coalesce(l.storage_files_count, 0)::bigint as storage_files,
    coalesce((l.storage_by_bucket -> 'catalog-snapshots' ->> 'bytes')::bigint, 0)::bigint as snapshots_bytes,
    coalesce(l.database_bytes_estimated, 0)::bigint as database_bytes_estimated,
    coalesce(t.traffic_days, 0) as traffic_days,
    coalesce(t.browser_egress_bytes_30d, 0) as browser_egress_bytes_30d,
    coalesce(t.server_egress_bytes_30d, 0) as server_egress_bytes_30d,
    coalesce(t.image_views_30d, 0) as image_views_30d,
    l.metric_date as last_usage_date,
    l.collected_at as last_collected_at
  from public.companies c
  left join latest l on l.company_id = c.id
  left join traffic t on t.company_id = c.id
  left join membros m on m.company_id = c.id
  left join lateral (
    select
      count(*) as total,
      count(*) filter (where p.image_url is not null and p.image_url <> '') as with_image,
      count(*) filter (
        where (p.image_url is not null and p.image_url <> '')
          and (p.image_thumbnail_url is null or p.image_thumbnail_url = '')
      ) as without_thumbnail
    from public.products p
    where p.company_id = c.id and coalesce(p.hidden, false) = false
  ) prod on true
  order by coalesce(l.storage_bytes, 0) desc, c.name asc;
$$;

revoke all on function public.admin_company_overview() from public, anon, authenticated;
grant execute on function public.admin_company_overview() to service_role;
