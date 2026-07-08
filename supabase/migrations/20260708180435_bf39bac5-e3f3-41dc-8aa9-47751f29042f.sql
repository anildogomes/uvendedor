
CREATE TABLE public.catalog_snapshots (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  product_count INTEGER NOT NULL DEFAULT 0,
  byte_size BIGINT NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_catalog_snapshots_company_created
  ON public.catalog_snapshots (company_id, created_at DESC);

GRANT SELECT ON public.catalog_snapshots TO authenticated;
GRANT ALL ON public.catalog_snapshots TO service_role;

ALTER TABLE public.catalog_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view company snapshots"
  ON public.catalog_snapshots FOR SELECT
  TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "Owners can delete company snapshots"
  ON public.catalog_snapshots FOR DELETE
  TO authenticated
  USING (public.has_company_role(company_id, 'OWNER'::membership_role));

-- Storage policies for catalog-snapshots bucket
-- Files are named <company_id>/<timestamp>.json
CREATE POLICY "Owners can read own company snapshots"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'catalog-snapshots'
    AND public.has_company_role(
      (split_part(name, '/', 1))::uuid,
      'OWNER'::membership_role
    )
  );

CREATE POLICY "Owners can delete own company snapshots"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'catalog-snapshots'
    AND public.has_company_role(
      (split_part(name, '/', 1))::uuid,
      'OWNER'::membership_role
    )
  );
