CREATE OR REPLACE FUNCTION public.log_products_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_company_id UUID;
BEGIN
  v_company_id := COALESCE(NEW.company_id, OLD.company_id);

  -- Sem empresa identificada, não há como registrar; não bloqueia a operação.
  IF v_company_id IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  INSERT INTO audit_log (company_id, user_id, user_name, action, entity_type, entity_id, entity_name, metadata)
  SELECT
    v_company_id,
    COALESCE(current_setting('request.jwt.claim.sub', true), auth.uid()::text)::uuid,
    COALESCE(
      (SELECT name FROM profiles WHERE id = COALESCE(current_setting('request.jwt.claim.sub', true), auth.uid()::text)::uuid),
      'Usuário'
    ),
    CASE TG_OP
      WHEN 'INSERT' THEN 'INSERT'
      WHEN 'UPDATE' THEN 'UPDATE'
      WHEN 'DELETE' THEN 'DELETE'
    END,
    'products',
    COALESCE(NEW.id, OLD.id),
    COALESCE(NEW.name, OLD.name, 'Produto'),
    jsonb_build_object(
      'trigger_op', TG_OP,
      'old_data', CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN row_to_json(OLD) END,
      'new_data', CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN row_to_json(NEW) END
    )
  ON CONFLICT DO NOTHING;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;