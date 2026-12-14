-- ============================================================================
-- Login da loja virtual privada por E-MAIL ou CNPJ/CPF (versão corrigida)
-- ============================================================================
-- CORREÇÃO: a versão anterior localizava o cliente apenas por documento
-- quando o vínculo estava em `distribuidor_lojistas`. Quem é aprovado no CRM
-- (aba "Lojistas") e faz login pelo E-MAIL não era encontrado, e o modal
-- acabava mostrando o aviso enganoso de que o login por e-mail estava
-- desativado.
--
-- Agora a função considera, dentro DA DISTRIBUIDORA da loja:
--   * `acessos_loja`        -> por e-mail ou por documento;
--   * `distribuidor_lojistas`-> por documento OU pelo e-mail do vínculo
--                              (`usuario_email`) OU pelo e-mail da conta
--                              de autenticação (`auth.users.email`).
--
-- A senha continua sendo conferida no hash guardado no Auth (independe do
-- provider de e-mail do Auth). SECURITY DEFINER, sem exposição de dados de
-- outras distribuidoras: todo o filtro é por `empresa_id`/`distribuidor_id`.
-- ============================================================================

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
  password_ok boolean,
  has_password boolean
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
  v_ident := lower(trim(coalesce(p_identifier, ''))));
  if p_company_id is null or v_ident = '' then
    return;
  end if;

  v_digits := regexp_replace(v_ident, '[^0-9]', '', 'g');

  v_user_id := null;
  v_email := null;

  -- 1) Fila de acesso da loja (`acessos_loja`).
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

  -- 2) Vínculo aprovado na aba "Lojistas" do CRM (`distribuidor_lojistas`):
  --    por documento, por `usuario_email` ou pelo e-mail da conta no Auth.
  if v_user_id is null and to_regclass('public.distribuidor_lojistas') is not null then
    execute $q$
      select l.usuario_id, coalesce(l.usuario_email, u.email)
        from public.distribuidor_lojistas l
        left join auth.users u on u.id = l.usuario_id
       where l.distribuidor_id = $1
         and lower(coalesce(l.status, '')) = 'aprovado'
         and l.usuario_id is not null
         and (
              ($3 <> '' and regexp_replace(coalesce(l.cnpj, ''), '[^0-9]', '', 'g') = $3)
           or (coalesce(l.usuario_email, '') <> '' and lower(l.usuario_email) = $2)
           or (coalesce(u.email, '') <> '' and lower(u.email) = $2)
         )
       order by l.usuario_id
       limit 1
    $q$
    into v_user_id, v_email
    using p_company_id, v_ident, v_digits;
  end if;

  -- 3) Cliente do CRM (Navegar -> Vendas -> Clientes) vinculado a loja.
  if v_user_id is null and to_regclass('public.customer_profiles') is not null then
    execute $q$
      select cp.user_id, cp.email
        from public.customer_profiles cp
        join public.distribuidor_lojistas l on l.usuario_id = cp.user_id
       where l.distribuidor_id = $1
         and lower(coalesce(l.status, '')) = 'aprovado'
         and (
              ($3 <> '' and regexp_replace(coalesce(l.cnpj, ''), '[^0-9]', '', 'g') = $3)
           or (coalesce(cp.email, '') <> '' and lower(cp.email) = $2)
         )
       order by cp.user_id
       limit 1
    $q$
    into v_user_id, v_email
    using p_company_id, v_ident, v_digits;
  end if;

  if v_user_id is null then
    return;
  end if;

  if coalesce(v_email, '') = '' then
    select u.email into v_email
      from auth.users u
     where u.id = v_user_id
     limit 1;
  end if;

  -- 4) Conferência da senha no hash do Auth.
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
  has_password := (v_hash is not null and v_hash <> '');
  return;
end;
$$;

revoke all on function public.store_customer_login_check(uuid, text, text) from public, anon, authenticated;
grant execute on function public.store_customer_login_check(uuid, text, text) to service_role;

comment on function public.store_customer_login_check(uuid, text, text) is
  'Confere cliente autorizado (e-mail ou CNPJ/CPF) dentro da distribuidora da loja e valida a senha no hash do Auth.';
