-- Criar bucket público para logos de marcas
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types, created_at, updated_at)
VALUES (
  'brand-logos',
  'brand-logos',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp'],
  NOW(),
  NOW()
)
ON CONFLICT (id) DO NOTHING;

-- Policy: qualquer usuário autenticado pode ver logos de marcas da própria empresa
CREATE POLICY "Brand logos are publicly accessible"
ON storage.objects
FOR SELECT
USING (bucket_id = 'brand-logos');

-- Policy: qualquer usuário autenticado pode fazer upload de logos de marcas
CREATE POLICY "Authenticated users can upload brand logos"
ON storage.objects
FOR INSERT
WITH CHECK (
  bucket_id = 'brand-logos'
  AND auth.role() = 'authenticated'
);

-- Policy: qualquer usuário autenticado pode atualizar logos de marcas
CREATE POLICY "Authenticated users can update brand logos"
ON storage.objects
FOR UPDATE
USING (
  bucket_id = 'brand-logos'
  AND auth.role() = 'authenticated'
)
WITH CHECK (
  bucket_id = 'brand-logos'
  AND auth.role() = 'authenticated'
);

-- Policy: qualquer usuário autenticado pode excluir logos de marcas
CREATE POLICY "Authenticated users can delete brand logos"
ON storage.objects
FOR DELETE
USING (
  bucket_id = 'brand-logos'
  AND auth.role() = 'authenticated'
);
