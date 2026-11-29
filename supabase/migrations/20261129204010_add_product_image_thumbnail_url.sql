-- Miniatura opcional para listagens. A imagem original continua em products.image_url.
-- A coluna não possui backfill e não altera RLS, políticas ou o isolamento por empresa.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS image_thumbnail_url text;

COMMENT ON COLUMN public.products.image_thumbnail_url IS
  'URL pública da miniatura WebP usada em listagens; products.image_url mantém a imagem original.';
