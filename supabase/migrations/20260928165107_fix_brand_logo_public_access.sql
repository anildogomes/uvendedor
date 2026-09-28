-- Garante que a vitrine pública da loja virtual possa ler os metadados das logos.
create policy brand_logos_public_read
  on public.brand_logos
  for select
  to anon, authenticated
  using (true);

-- Garante que o bucket usado pelas URLs públicas de logos fique acessível ao site público.
update storage.buckets
set public = true
where id = 'brand-logos';

-- A URL pública só pode ser exibida se o objeto também puder ser lido pelo papel anônimo.
create policy brand_logos_storage_public_read
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'brand-logos');
