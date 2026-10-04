ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS plan text NOT NULL DEFAULT 'free';
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS access_blocked boolean NOT NULL DEFAULT false;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_plan_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_plan_check CHECK (plan IN ('free','premium','special','vip','supreme','vitalicio'));