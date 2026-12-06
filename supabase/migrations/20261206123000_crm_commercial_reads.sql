-- =========================================================
-- CRM Comercial — Leituras de apoio, alertas e perfil do vendedor
--
--  - crm_company_sellers : lista os vendedores da empresa (nome, papel e
--    classificação interno/externo). Necessária porque a tabela
--    `memberships` só é visível pelo próprio usuário ou pelo OWNER —
--    o vendedor comum precisa do filtro por vendedor do dashboard.
--  - crm_alerts : alertas de vencimento e de iminência calculados NO BANCO,
--    usando a data/hora atual e o fuso configurado da empresa.
--  - crm_set_seller_profile : grava a classificação (interno/externo) do
--    usuário autenticado na empresa.
-- =========================================================

-- ---------------------------------------------------------------
-- 1. Vendedores da empresa
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_company_sellers(p_company uuid)
RETURNS TABLE(
  user_id uuid,
  name text,
  email text,
  role public.membership_role,
  is_manager boolean,
  seller_type text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    m.user_id,
    COALESCE(p.name, p.email, m.user_id::text) AS name,
    p.email,
    m.role,
    m.is_manager,
    sp.seller_type
  FROM public.memberships m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  LEFT JOIN public.crm_seller_profiles sp
    ON sp.user_id = m.user_id AND sp.company_id = m.company_id
  WHERE m.company_id = p_company
    AND m.status = 'ACTIVE'
  ORDER BY 1;
END $$;
REVOKE ALL ON FUNCTION public.crm_company_sellers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_company_sellers(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 2. Alertas internos (vencimento / iminência) calculados no banco
--    - 'vencido'  : horário previsto já passou e o registro segue pendente
--    - 'imediato' : começa em até 60 minutos
--    - 'hoje'     : retorno agendado para hoje
-- O vendedor comum só recebe os alertas que lhe são responsáveis;
-- o gerente/OWNER recebe todos da empresa.
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_alerts(p_company uuid)
RETURNS TABLE(
  id uuid,
  interaction_id uuid,
  type text,
  title text,
  body text,
  scheduled_at timestamptz,
  user_id uuid,
  delay_minutes integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text;
  v_manage boolean;
  v_today date;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  SELECT c.timezone INTO v_tz FROM public.companies c WHERE c.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');
  v_today := (now() AT TIME ZONE v_tz)::date;
  v_manage := public.crm_can_manage_company(p_company);

  RETURN QUERY
  SELECT
    si.id,
    si.id,
    CASE
      WHEN si.scheduled_at <= now() THEN 'vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'imediato'
      ELSE 'hoje'
    END AS type,
    CASE
      WHEN si.scheduled_at <= now() THEN 'Atendimento vencido'
      WHEN si.scheduled_at <= now() + interval '60 minutes' THEN 'Atendimento próximo do horário'
      ELSE 'Retorno agendado para hoje'
    END AS title,
    COALESCE(cust.name, si.prospect_name, 'Cliente não informado') || ' — ' || COALESCE(si.subject, 'Atendimento') AS body,
    si.scheduled_at,
    si.assigned_to,
    GREATEST(0, (EXTRACT(EPOCH FROM (now() - si.scheduled_at)) / 60)::int) AS delay_minutes
  FROM public.service_interactions si
  LEFT JOIN public.customers cust ON cust.id = si.customer_id AND cust.company_id = si.company_id
  WHERE si.company_id = p_company
    AND si.status NOT IN ('concluido', 'cancelado')
    AND si.scheduled_at IS NOT NULL
    AND (
      si.scheduled_at <= now()
      OR si.scheduled_at <= now() + interval '60 minutes'
      OR (si.scheduled_at AT TIME ZONE v_tz)::date = v_today
    )
    AND (v_manage OR si.assigned_to = v_uid OR si.created_by = v_uid)
  ORDER BY si.scheduled_at ASC;
END $$;
REVOKE ALL ON FUNCTION public.crm_alerts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_alerts(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------
-- 3. Perfil do vendedor (interno/externo) na empresa
-- ---------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_set_seller_profile(p_company uuid, p_seller_type text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;
  IF p_seller_type IS NULL OR p_seller_type NOT IN ('interno', 'externo') THEN
    RAISE EXCEPTION 'Tipo de vendedor inválido.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.crm_seller_profiles (company_id, user_id, seller_type)
  VALUES (p_company, v_uid, p_seller_type)
  ON CONFLICT (company_id, user_id)
  DO UPDATE SET seller_type = EXCLUDED.seller_type, updated_at = now()
  RETURNING id INTO v_id;

  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.crm_set_seller_profile(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_set_seller_profile(uuid, text) TO authenticated, service_role;
