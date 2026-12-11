CREATE OR REPLACE FUNCTION public.crm_log_permission_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_company uuid;
  v_user_id uuid;
  v_user_name text;
  v_permission text;
  v_allowed boolean;
  v_membership uuid;
  v_entity_id uuid;
BEGIN
  v_company := NULL;
  v_permission := NULL;
  v_allowed := NULL;
  v_membership := NULL;
  v_entity_id := NULL;

  IF TG_OP = 'DELETE' THEN
    v_membership := OLD.membership_id;
    v_permission := OLD.permission_key;
    v_allowed := OLD.allowed;
    v_entity_id := OLD.id;
  ELSE
    v_membership := NEW.membership_id;
    v_permission := NEW.permission_key;
    v_allowed := NEW.allowed;
    v_entity_id := NEW.id;
  END IF;

  SELECT m.company_id, m.user_id INTO v_company, v_user_id
    FROM public.memberships m WHERE m.id = v_membership;

  IF v_company IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  SELECT p.name::text INTO v_user_name FROM public.profiles p WHERE p.id = auth.uid();

  INSERT INTO public.audit_log (
    company_id, user_id, user_name, action, entity_type, entity_id, entity_name, metadata
  ) VALUES (
    v_company,
    auth.uid(),
    v_user_name,
    CASE TG_OP
      WHEN 'INSERT' THEN 'permission.create'
      WHEN 'UPDATE' THEN 'permission.update'
      ELSE 'permission.delete'
    END,
    'member_permissions',
    v_entity_id,
    v_permission,
    jsonb_build_object(
      'membership_id', v_membership,
      'permission_key', v_permission,
      'allowed', v_allowed,
      'allowed_anterior', CASE WHEN TG_OP = 'UPDATE' THEN OLD.allowed ELSE NULL END
    )
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.crm_log_permission_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_log_permission_change() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_crm_member_permissions_audit ON public.member_permissions;
CREATE TRIGGER trg_crm_member_permissions_audit
  AFTER INSERT OR UPDATE OR DELETE ON public.member_permissions
  FOR EACH ROW EXECUTE FUNCTION public.crm_log_permission_change();
