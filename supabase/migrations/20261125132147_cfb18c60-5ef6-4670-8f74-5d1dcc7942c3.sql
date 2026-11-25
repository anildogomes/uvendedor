CREATE OR REPLACE FUNCTION public.create_company_with_owner(_name text, _slug text, _entity_type entity_type, _tax_id text, _legal_name text)
RETURNS TABLE(id uuid, slug text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _cid uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF coalesce(length(trim(_name)),0) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Nome inválido'; END IF;
  IF _slug !~ '^[a-z0-9-]{1,80}$' THEN RAISE EXCEPTION 'Endereço inválido'; END IF;
  IF (SELECT count(*) FROM memberships m WHERE m.user_id = _uid AND m.role = 'OWNER') >= 10 THEN
    RAISE EXCEPTION 'Limite de empresas atingido';
  END IF;
  INSERT INTO companies(name, slug, entity_type, tax_id, legal_name)
  VALUES (trim(_name), _slug, _entity_type, left(_tax_id, 20), nullif(left(trim(coalesce(_legal_name,'')), 160), ''))
  RETURNING companies.id INTO _cid;
  INSERT INTO memberships(user_id, company_id, role, status) VALUES (_uid, _cid, 'OWNER', 'ACTIVE');
  RETURN QUERY SELECT _cid, _slug;
END $$;
REVOKE ALL ON FUNCTION public.create_company_with_owner(text,text,entity_type,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_company_with_owner(text,text,entity_type,text,text) TO authenticated;
DROP POLICY IF EXISTS "Signed-in users create companies" ON public.companies;