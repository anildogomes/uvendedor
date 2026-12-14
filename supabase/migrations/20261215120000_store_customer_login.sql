-- Login da loja virtual privada por e-mail OU CNPJ/CPF.
-- Confere, dentro da distribuidora da loja:
--   1) se o documento/e-mail pertence a um cliente daquela distribuidora;
--   2) se existe vinculo APROVADO para aquela loja;
--   3) se a senha informada confere com o hash guardado no Auth.
-- Executa com SECURITY DEFINER e nao expoe dados de outras distribuidoras.

create extension if not exists pgcrypto;

create or replace function public.store_customer_login_check(
  p_company_id uuid,
  p_identifier text,
  p_password text
)
returns table (
  user_id uuid,
  customer_email text,
  approved boolean,
  password_ok boolean
)
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_digits text;
  v_ident text;
  v_user_id uuid;
  v_email text;
  v_hash text;
  v_ok boolean;
begin
  v_ident := lower(trim(coalesce(p_identifier, '')));
  if p_company_id is null or v_ident = '' then
    return;
  end if;

  v_digits := regexp_replace(v_ident, '[^0-9]', '', 'g');

  -- 1) Cliente com acesso APROVADO nesta loja (mirrors da aba "Lojistas").
  v_user_id := null;
  v_email := null;

  if to_regclass('public.acessos_loja') is not null then
    execute $q$
      select a.user_id, a.email
        from public.acessos_loja a
       where a.empresa_id = $1
         and lower(coalesce(a.status, '')) = 'aprovado'
         and (
              (coalesce(a.email, '') <> '' and lower(a.email) = $2)
           or ($3 <> '' and regexp_replace(coalesce(a.cnpj, ''), '[^0-9]', '', 'g') = $3)
         )
       order by a.user_id
       limit 1
    $q$
    into v_user_id, v_email
    using p_company_id, v_ident, v_digits;
  end if;

  -- 2) Vinculo aprovado na aba "Lojistas" do CRM (documento + status).
  if v_user_id is null and v_digits <> '' and to_regclass('public.distribuidor_lojistas') is not null then
    execute $q$
      select l.usuario_id
        from public.distribuidor_lojistas l
       where l.distribuidor_id = $1
         and lower(coalesce(l.status, '')) = 'aprovado'
         and regexp_replace(coalesce(l.cnpj, ''), '[^0-9]', '', 'g') = $2
       limit 1
    $q$
    into v_user_id
    using p_company_id, v_digits;
  end if;

  if v_user_id is null then
    return;
  end if;

  -- E-mail de contato da conta (usado na emissao da sessao).
  if coalesce(v_email, '') = '' then
    select u.email into v_email
      from auth.users u
     where u.id = v_user_id
     limit 1;
  end if;

  -- 3) Conferencia da senha no hash do Auth (independe do provider de e-mail).
  v_ok := false;
  select u.encrypted_password into v_hash
    from auth.users u
   where u.id = v_user_id
   limit 1;

  if v_hash is not null and v_hash <> '' and v_hash ~ '^\$2[aby]\$' then
    v_ok := (crypt(coalesce(p_password, ''), v_hash) = v_hash);
  end if;

  user_id := v_user_id;
  customer_email := v_email;
  approved := true;
  password_ok := v_ok;
  return;
end;
$$;

revoke all on function public.store_customer_login_check(uuid, text, text) from public, anon, authenticated;
grant execute on function public.store_customer_login_check(uuid, text, text) to service_role;
