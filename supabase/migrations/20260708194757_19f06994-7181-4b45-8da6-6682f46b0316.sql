
CREATE TABLE public.catalog_restore_log (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  snapshot_id UUID REFERENCES public.catalog_snapshots(id) ON DELETE SET NULL,
  restored_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  fields TEXT[] NOT NULL DEFAULT '{}',
  recreate_missing BOOLEAN NOT NULL DEFAULT false,
  updated_count INT NOT NULL DEFAULT 0,
  created_count INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  safety_snapshot_id UUID REFERENCES public.catalog_snapshots(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_catalog_restore_log_company_created
  ON public.catalog_restore_log (company_id, created_at DESC);

GRANT SELECT, INSERT ON public.catalog_restore_log TO authenticated;
GRANT ALL ON public.catalog_restore_log TO service_role;

ALTER TABLE public.catalog_restore_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view restore log of their company"
  ON public.catalog_restore_log
  FOR SELECT
  TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Owners can insert restore log"
  ON public.catalog_restore_log
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_company_role(company_id, 'OWNER'::membership_role));
