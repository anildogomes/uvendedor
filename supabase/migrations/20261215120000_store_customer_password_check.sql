-- Verificação de senha do cliente da loja virtual, feita no servidor.
-- Compara a senha informada com o hash (bcrypt/crypt) guardado em auth.users
-- e devolve o id do usuário quando a senha confere. Caso contrário, devolve null.
-- A função é SECURITY DEFINER e não é exposta ao anon/authenticated: apenas
-- o service_role (usado pelas server functions) pode executá-la.

create or replace function public.store_customer_password_check(
  p_email text,
  p_password text
)
returns uuid
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_email is null or btrim(p_email) = '' then
    return null;
  end if;
  if p_password is null or p_password = '' then
    return null;
  end if;

  select u.id into v_id
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and u.encrypted_password is not null
    and u.encrypted_password <> ''
    and crypt(p_password, u.encrypted_password) = u.encrypted_password
  limit 1;

  return v_id;
end;
$$;

revoke all on function public.store_customer_password_check(text, text) from public;
revoke all on function public.store_customer_password_check(text, text) from anon;
revoke all on function public.store_customer_password_check(text, text) from authenticated;
grant execute on function public.store_customer_password_check(text, text) to service_role;
