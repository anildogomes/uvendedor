-- ============================================================================
-- 1) Solicitações de cadastro comercial: RLS por distribuidora
-- ============================================================================
-- A tabela store_commercial_requests guarda solicitações de novos clientes da
-- loja virtual privada. Nenhuma distribuidora pode ver (nem apagar) as
-- solicitações de outra. A gravação é feita pelo servidor (service role),
-- então o INSERT do anon fica bloqueado; o SELECT é liberado apenas para o
-- dono da empresa (membership ativa).

alter table public.store_commercial_requests enable row level security;

drop policy if exists "store_commercial_requests_select_own" on public.store_commercial_requests;
create policy "store_commercial_requests_select_own"
  on public.store_commercial_requests
  for select
  using (
    exists (
      select 1
      from public.memberships m
      where m.user_id = auth.uid()
        and m.company_id = store_commercial_requests.company_id
        and m.status = 'active'
    )
  );

drop policy if exists "store_commercial_requests_insert_public" on public.store_commercial_requests;
drop policy if exists "store_commercial_requests_update_public" on public.store_commercial_requests;
drop policy if exists "store_commercial_requests_delete_public" on public.store_commercial_requests;

-- ============================================================================
-- 2)acessos_loja: aceitar também CPF (11 dígitos), não apenas CNPJ (14)
-- ============================================================================
-- A ativação de conta gera uma linha em acessos_loja para o cliente. Clientes
-- pessoa física têm CPF (11 dígitos) e o gatilho antigo exigia 14 dígitos,
-- o que fazia a ativação falhar (e o cliente ficar sem preços).
-- O gatilho é removido e recriado com a validação correta (11 ou 14 dígitos).

do $$
declare
  trig record;
begin
  for trig in
    select tgname
    from pg_trigger
    where tgrelid = 'public.acessos_loja'::regclass
      and not tgisinternal
  loop
    execute format('drop trigger if exists %I on public.acessos_loja;', trig.tgname);
  end loop;
end $$;

create or replace function public.fn_acessos_loja_cnpj_valido()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(new.cnpj, ''), '[^0-9]', '', 'g');

  if v_digits is null or v_digits = '' then
    return new;
  end if;

  if length(v_digits) not in (11, 14) then
    raise exception 'CNPJ/CPF inválido: esperado 11 (CPF) ou 14 (CNPJ) dígitos, recebido %', length(v_digits);
  end if;

  new.cnpj := v_digits;
  return new;
end;
$$;

drop trigger if exists acessos_loja_valida_cnpj on public.acessos_loja;
create trigger acessos_loja_valida_cnpj
  before insert or update on public.acessos_loja
  for each row execute function public.fn_acessos_loja_cnpj_valido();
