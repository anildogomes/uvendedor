create or replace function public.delete_product_category(
  _company uuid,
  _category uuid
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.product_categories
    where id = _category
      and company_id = _company
  ) then
    raise exception 'Categoria não encontrada.';
  end if;

  with recursive descendants as (
    select id
    from public.product_categories
    where id = _category
      and company_id = _company

    union all

    select child.id
    from public.product_categories child
    join descendants parent on child.parent_id = parent.id
    where child.company_id = _company
  )
  delete from public.product_category_assignments assignment
  using descendants
  where assignment.category_id = descendants.id
    and assignment.company_id = _company;

  with recursive descendants as (
    select id
    from public.product_categories
    where id = _category
      and company_id = _company

    union all

    select child.id
    from public.product_categories child
    join descendants parent on child.parent_id = parent.id
    where child.company_id = _company
  )
  delete from public.product_categories category
  using descendants
  where category.id = descendants.id
    and category.company_id = _company;
end;
$$;

grant execute on function public.delete_product_category(uuid, uuid) to authenticated;
