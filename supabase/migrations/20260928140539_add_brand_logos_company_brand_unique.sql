-- Adiciona constraint única em brand_logos para permitir upsert por (company_id, brand_name)
-- Executar no Supabase SQL Editor

ALTER TABLE brand_logos
ADD CONSTRAINT brand_logos_company_brand_unique UNIQUE (company_id, brand_name);
