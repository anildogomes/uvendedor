
ALTER TABLE public.product_demands
  ADD COLUMN IF NOT EXISTS requester_name text,
  ADD COLUMN IF NOT EXISTS requester_whatsapp text;

CREATE INDEX IF NOT EXISTS idx_product_demands_dedupe
  ON public.product_demands (company_id, product_id, requester_whatsapp, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_demands_company_status
  ON public.product_demands (company_id, status, created_at DESC);
