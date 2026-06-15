
-- Audit log
CREATE TABLE public.product_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  user_id uuid,
  field text NOT NULL,
  old_value text,
  new_value text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.product_audit_log TO authenticated;
GRANT ALL ON public.product_audit_log TO service_role;

ALTER TABLE public.product_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "members can read product audit"
  ON public.product_audit_log FOR SELECT TO authenticated
  USING (public.is_member_of(company_id));

CREATE POLICY "members can insert product audit"
  ON public.product_audit_log FOR INSERT TO authenticated
  WITH CHECK (public.is_member_of(company_id) AND user_id = auth.uid());

CREATE INDEX idx_product_audit_product_created ON public.product_audit_log(product_id, created_at DESC);
CREATE INDEX idx_product_audit_company_created ON public.product_audit_log(company_id, created_at DESC);

-- Restock columns
ALTER TABLE public.product_demands
  ADD COLUMN restock_pending boolean NOT NULL DEFAULT false,
  ADD COLUMN restock_notified_at timestamptz;

CREATE INDEX idx_product_demands_restock ON public.product_demands(company_id, restock_pending) WHERE restock_pending = true;

-- Trigger: when product stock goes from <=0 to >0, mark open/in_progress demands as restock_pending
CREATE OR REPLACE FUNCTION public.mark_demands_restock_on_stock_replenish()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(OLD.stock, 0) <= 0 AND COALESCE(NEW.stock, 0) > 0 THEN
    UPDATE public.product_demands
       SET restock_pending = true,
           restock_notified_at = NULL,
           updated_at = now()
     WHERE company_id = NEW.company_id
       AND product_id = NEW.id
       AND status IN ('open','in_progress');
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_products_restock
AFTER UPDATE OF stock ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.mark_demands_restock_on_stock_replenish();
