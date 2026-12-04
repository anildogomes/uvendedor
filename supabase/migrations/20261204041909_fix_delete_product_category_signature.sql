drop function if exists public.delete_product_category(uuid, uuid);

create function public.delete_product_category(
  _category uuid,
  _company uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  category_to_delete uuid;
begin
  if not exists (
    select 1
    from public.product_categories
    where id = _category
      and company_id = _company
  ) then
    raise exception 'Categoria não encontrada.';
  end if;

  delete from public.product_category_assignments assignment
  where assignment.company_id = _company
    and assignment.category_id in (
      with recursive descendants as (
        select id, 0 as depth
        from public.product_categories
        where id = _category
          and company_id = _company

        union all

        select child.id, parent.depth + 1
        from public.product_categories child
        join descendants parent on child.parent_id = parent.id
        where child.company_id = _company
      )
      select id
      from descendants
    );

  for category_to_delete in
    with recursive descendants as (
      select id, 0 as depth
      from public.product_categories
      where id = _category
        and company_id = _company

      union all

      select child.id, parent.depth + 1
      from public.product_categories child
      join descendants parent on child.parent_id = parent.id
      where child.company_id = _company
    )
    select id
    from descendants
    order by depth desc, id
  loop
    delete from public.product_categories
    where id = category_to_delete
      and company_id = _company;
  end loop;
end;
$$;

revoke execute on function public.delete_product_category(uuid, uuid) from public;
grant execute on function public.delete_product_category(uuid, uuid) to authenticated;
