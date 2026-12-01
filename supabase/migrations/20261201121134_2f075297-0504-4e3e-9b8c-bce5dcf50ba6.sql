CREATE TABLE IF NOT EXISTS public.thumbnail_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  kind text NOT NULL,
  message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_attempt_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1,
  attempt_token uuid NOT NULL DEFAULT gen_random_uuid(),
  CONSTRAINT thumbnail_failures_company_url_key UNIQUE (company_id, image_url)
);

ALTER TABLE public.thumbnail_failures
  ADD COLUMN IF NOT EXISTS attempt_token uuid NOT NULL DEFAULT gen_random_uuid();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.thumbnail_failures TO authenticated;
GRANT ALL ON public.thumbnail_failures TO service_role;

CREATE INDEX IF NOT EXISTS thumbnail_failures_company_last_attempt_idx
  ON public.thumbnail_failures (company_id, last_attempt_at DESC);

ALTER TABLE public.thumbnail_failures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "thumbnail_failures_select_managers" ON public.thumbnail_failures;
DROP POLICY IF EXISTS "thumbnail_failures_insert_managers" ON public.thumbnail_failures;
DROP POLICY IF EXISTS "thumbnail_failures_update_managers" ON public.thumbnail_failures;
DROP POLICY IF EXISTS "thumbnail_failures_delete_managers" ON public.thumbnail_failures;

CREATE POLICY "thumbnail_failures_select_managers" ON public.thumbnail_failures
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = auth.uid() AND m.company_id = thumbnail_failures.company_id AND m.status = 'ACTIVE' AND (m.role = 'OWNER' OR m.is_manager)));

CREATE POLICY "thumbnail_failures_insert_managers" ON public.thumbnail_failures
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = auth.uid() AND m.company_id = thumbnail_failures.company_id AND m.status = 'ACTIVE' AND (m.role = 'OWNER' OR m.is_manager)));

CREATE POLICY "thumbnail_failures_update_managers" ON public.thumbnail_failures
  FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = auth.uid() AND m.company_id = thumbnail_failures.company_id AND m.status = 'ACTIVE' AND (m.role = 'OWNER' OR m.is_manager)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = auth.uid() AND m.company_id = thumbnail_failures.company_id AND m.status = 'ACTIVE' AND (m.role = 'OWNER' OR m.is_manager)));

CREATE POLICY "thumbnail_failures_delete_managers" ON public.thumbnail_failures
  FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.memberships m WHERE m.user_id = auth.uid() AND m.company_id = thumbnail_failures.company_id AND m.status = 'ACTIVE' AND (m.role = 'OWNER' OR m.is_manager)));