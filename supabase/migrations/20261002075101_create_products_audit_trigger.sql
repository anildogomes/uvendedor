-- Criar função DEDICADA para auditoria da tabela products
-- Não recria log_audit_action (já existe e é compartilhada)
CREATE OR REPLACE FUNCTION log_products_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO audit_log (company_id, user_id, user_name, action, entity_type, entity_id, entity_name, metadata)
  SELECT
    NEW.company_id,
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
$$;

-- Recriar trigger na products (remove antes se existir)
DROP TRIGGER IF EXISTS trg_products_audit_log ON products;

CREATE TRIGGER trg_products_audit_log
AFTER INSERT OR UPDATE OR DELETE ON products
FOR EACH ROW EXECUTE FUNCTION log_products_audit();
