ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'CRM';
CREATE INDEX IF NOT EXISTS quotes_company_origin_idx ON public.quotes(company_id, origin);