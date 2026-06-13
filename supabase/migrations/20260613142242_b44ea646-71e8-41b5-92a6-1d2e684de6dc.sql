DO $$ BEGIN
  CREATE TYPE public.entity_type AS ENUM ('PF','PJ');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS entity_type public.entity_type,
  ADD COLUMN IF NOT EXISTS tax_id text,
  ADD COLUMN IF NOT EXISTS legal_name text;