GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_categories TO authenticated;
GRANT ALL ON public.product_categories TO service_role;
DROP POLICY IF EXISTS "Categories writable by owners and admins" ON public.product_categories;
CREATE POLICY "Owners manage category organization" ON public.product_categories FOR ALL TO authenticated USING (public.has_company_role(company_id, 'OWNER')) WITH CHECK (public.has_company_role(company_id, 'OWNER'));
CREATE OR REPLACE FUNCTION public.validate_category_parent() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF btrim(NEW.name) = '' THEN RAISE EXCEPTION 'Informe o nome da categoria'; END IF;
 IF TG_OP = 'UPDATE' AND NEW.company_id <> OLD.company_id THEN RAISE EXCEPTION 'A empresa da categoria não pode ser alterada'; END IF;
 IF NEW.parent_id IS NOT NULL THEN
  IF NOT EXISTS (SELECT 1 FROM public.product_categories WHERE id=NEW.parent_id AND company_id=NEW.company_id) THEN RAISE EXCEPTION 'Categoria superior inválida'; END IF;
  IF EXISTS (WITH RECURSIVE ancestors AS (SELECT id,parent_id FROM public.product_categories WHERE id=NEW.parent_id UNION SELECT c.id,c.parent_id FROM public.product_categories c JOIN ancestors a ON c.id=a.parent_id) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN RAISE EXCEPTION 'Não é possível criar um ciclo entre categorias'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER validate_category_parent_before_write BEFORE INSERT OR UPDATE ON public.product_categories FOR EACH ROW EXECUTE FUNCTION public.validate_category_parent();
CREATE TABLE public.product_category_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
 category_id uuid NOT NULL REFERENCES public.product_categories(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(product_id,category_id)
);
GRANT SELECT, INSERT, DELETE ON public.product_category_assignments TO authenticated;
GRANT ALL ON public.product_category_assignments TO service_role;
ALTER TABLE public.product_category_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read assignments" ON public.product_category_assignments FOR SELECT TO authenticated USING (public.is_member_of(company_id));
CREATE POLICY "Owners add assignments" ON public.product_category_assignments FOR INSERT TO authenticated WITH CHECK (public.has_company_role(company_id,'OWNER') AND EXISTS(SELECT 1 FROM public.products p WHERE p.id=product_id AND p.company_id=product_category_assignments.company_id) AND EXISTS(SELECT 1 FROM public.product_categories c WHERE c.id=category_id AND c.company_id=product_category_assignments.company_id));
CREATE POLICY "Owners remove assignments" ON public.product_category_assignments FOR DELETE TO authenticated USING (public.has_company_role(company_id,'OWNER'));
CREATE INDEX product_category_assignments_company_idx ON public.product_category_assignments(company_id);
CREATE INDEX product_category_assignments_category_idx ON public.product_category_assignments(category_id);
CREATE TRIGGER assignments_updated_at BEFORE UPDATE ON public.product_category_assignments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
INSERT INTO public.product_categories(company_id,name,slug)
SELECT DISTINCT p.company_id,btrim(p.category),'legacy-' || md5(btrim(p.category)) FROM public.products p WHERE nullif(btrim(p.category),'') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.product_categories c WHERE c.company_id=p.company_id AND c.parent_id IS NULL AND c.name=btrim(p.category)) ON CONFLICT DO NOTHING;
INSERT INTO public.product_category_assignments(company_id,product_id,category_id)
SELECT p.company_id,p.id,c.id FROM public.products p JOIN public.product_categories c ON c.company_id=p.company_id AND c.parent_id IS NULL AND c.name=btrim(p.category) ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.assign_product_categories(_company uuid,_products uuid[],_categories uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE added integer; requested integer;
BEGIN
 IF NOT public.has_company_role(_company,'OWNER') THEN RAISE EXCEPTION 'Acesso negado'; END IF;
 IF coalesce(cardinality(_products),0)=0 OR coalesce(cardinality(_categories),0)=0 THEN RAISE EXCEPTION 'Selecione produtos e categorias'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(_products) x WHERE NOT EXISTS(SELECT 1 FROM public.products p WHERE p.id=x AND p.company_id=_company)) OR EXISTS(SELECT 1 FROM unnest(_categories) x WHERE NOT EXISTS(SELECT 1 FROM public.product_categories c WHERE c.id=x AND c.company_id=_company)) THEN RAISE EXCEPTION 'Produtos ou categorias inválidos'; END IF;
 SELECT count(*) INTO requested FROM (SELECT DISTINCT unnest(_products)) p CROSS JOIN (SELECT DISTINCT unnest(_categories)) c;
 INSERT INTO public.product_category_assignments(company_id,product_id,category_id) SELECT _company,p.id,c.id FROM (SELECT DISTINCT unnest(_products) id) p CROSS JOIN (SELECT DISTINCT unnest(_categories) id) c ON CONFLICT(product_id,category_id) DO NOTHING;
 GET DIAGNOSTICS added=ROW_COUNT;
 RETURN jsonb_build_object('added',added,'duplicates',requested-added);
END; $$;
REVOKE ALL ON FUNCTION public.assign_product_categories(uuid,uuid[],uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.assign_product_categories(uuid,uuid[],uuid[]) TO authenticated;
CREATE VIEW public.crm_categorized_products WITH (security_invoker=true) AS SELECT vp.*, coalesce(cat.names,'') AS category_names, coalesce(cat.ids,'{}'::uuid[]) AS category_ids FROM public.visible_products vp LEFT JOIN LATERAL (SELECT string_agg(DISTINCT c.name,' | ') AS names,array_agg(DISTINCT c.id) AS ids FROM public.product_category_assignments a JOIN public.product_categories c ON c.id=a.category_id WHERE a.product_id=vp.id AND a.company_id=vp.company_id) cat ON true;
GRANT SELECT ON public.crm_categorized_products TO authenticated;
GRANT ALL ON public.crm_categorized_products TO service_role;