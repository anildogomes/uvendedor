-- Função que loga ações em qualquer tabela do CRM
CREATE OR REPLACE FUNCTION log_audit_action()
RETURNS TRIGGER AS $$
DECLARE
  v_user_id UUID;
  v_user_name TEXT;
  v_action TEXT;
  v_entity_type TEXT;
  v_entity_id UUID;
  v_entity_name TEXT;
  v_company_id UUID;
BEGIN
  -- Tenta obter user do contexto de auth via SECURITY DEFINER
  BEGIN
    v_user_id := auth.uid();
  EXCEPTION WHEN OTHERS THEN
    v_user_id := NULL;
  END;

  -- Busca nome do usuário pela membership mais próxima
  IF v_user_id IS NOT NULL THEN
    BEGIN
      SELECT p.name::TEXT INTO v_user_name
      FROM profiles p
      JOIN memberships m ON m.user_id = p.id
      WHERE p.id = v_user_id
      LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
      v_user_name := NULL;
    END;
  END IF;

  -- Determina ação, entidade e company
  IF (TG_OP = 'INSERT') THEN
    v_action := 'INSERT';
    v_entity_id := NEW.id;
    v_company_id := NEW.company_id;
  ELSIF (TG_OP = 'UPDATE') THEN
    v_action := 'UPDATE';
    v_entity_id := NEW.id;
    v_company_id := NEW.company_id;
  ELSIF (TG_OP = 'DELETE') THEN
    v_action := 'DELETE';
    v_entity_id := OLD.id;
    v_company_id := OLD.company_id;
  END IF;

  v_entity_type := TG_TABLE_NAME;

  -- Extrai entity_name por tabela
  IF TG_TABLE_NAME = 'products' THEN
    v_entity_name := COALESCE(NEW.name, OLD.name);
    -- Detecta upload de imagem
    IF TG_OP = 'UPDATE' AND OLD.image_url IS DISTINCT FROM NEW.image_url
       AND NEW.image_url IS NOT NULL AND NEW.image_url != '' THEN
      v_action := 'product.image.upload';
      v_entity_name := NEW.name;
    END IF;
  ELSIF TG_TABLE_NAME = 'orders' THEN
    v_entity_name := COALESCE(NEW.customer_name, OLD.customer_name);
    IF TG_OP = 'INSERT' THEN
      v_action := 'order.submit';
    END IF;
  ELSIF TG_TABLE_NAME = 'customers' THEN
    v_entity_name := COALESCE(NEW.name, OLD.name);
  ELSIF TG_TABLE_NAME = 'quotes' THEN
    v_entity_name := COALESCE(NEW.customer_name, OLD.customer_name);
  ELSIF TG_TABLE_NAME = 'product_demands' THEN
    v_entity_name := COALESCE(NEW.product_name, OLD.product_name);
    IF TG_OP = 'INSERT' THEN
      v_action := 'product.demand.create';
    END IF;
  END IF;

  -- Insere no audit_log se company_id existir
  IF v_company_id IS NOT NULL THEN
    INSERT INTO audit_log (company_id, user_id, user_name, action, entity_type, entity_id, entity_name, created_at)
    VALUES (v_company_id, v_user_id, v_user_name, v_action, v_entity_type, v_entity_id, v_entity_name, NOW());
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger: products
DROP TRIGGER IF EXISTS trg_products_audit ON products;
CREATE TRIGGER trg_products_audit
  AFTER INSERT OR UPDATE OR DELETE ON products
  FOR EACH ROW EXECUTE FUNCTION log_audit_action();

-- Trigger: orders
DROP TRIGGER IF EXISTS trg_orders_audit ON orders;
CREATE TRIGGER trg_orders_audit
  AFTER INSERT OR UPDATE OR DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION log_audit_action();

-- Trigger: customers
DROP TRIGGER IF EXISTS trg_customers_audit ON customers;
CREATE TRIGGER trg_customers_audit
  AFTER INSERT OR UPDATE OR DELETE ON customers
  FOR EACH ROW EXECUTE FUNCTION log_audit_action();

-- Trigger: quotes
DROP TRIGGER IF EXISTS trg_quotes_audit ON quotes;
CREATE TRIGGER trg_quotes_audit
  AFTER INSERT OR UPDATE OR DELETE ON quotes
  FOR EACH ROW EXECUTE FUNCTION log_audit_action();

-- Trigger: product_demands
DROP TRIGGER IF EXISTS trg_product_demands_audit ON product_demands;
CREATE TRIGGER trg_product_demands_audit
  AFTER INSERT OR UPDATE OR DELETE ON product_demands
  FOR EACH ROW EXECUTE FUNCTION log_audit_action();
