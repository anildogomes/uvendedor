CREATE OR REPLACE FUNCTION public.crm_management_dashboard(
  p_company uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_seller uuid DEFAULT NULL,
  p_seller_type text DEFAULT NULL,
  p_channel text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_stage text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tz text;
  v_seller uuid;
  v_seller_type text := NULLIF(btrim(COALESCE(p_seller_type, '')), '');
  v_channel text := NULLIF(btrim(COALESCE(p_channel, '')), '');
  v_status text := NULLIF(btrim(COALESCE(p_status, '')), '');
  v_stage text := NULLIF(btrim(COALESCE(p_stage, '')), '');
  v_start timestamptz := COALESCE(p_start, now() - interval '30 days');
  v_end timestamptz := COALESCE(p_end, now());
  v_atendimentos integer := 0;
  v_prospeccoes integer := 0;
  v_convertidos integer := 0;
  v_perdidas integer := 0;
  v_vencidos integer := 0;
  v_compromissos integer := 0;
  v_fu_concluidos integer := 0;
  v_fu_cumpridos integer := 0;
  v_fu_pendentes integer := 0;
  v_kpis jsonb;
  v_qualidade jsonb;
  v_ranking jsonb;
  v_series jsonb;
  v_produtividade jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.is_member_of(p_company) THEN
    RAISE EXCEPTION 'Sem acesso a esta empresa.' USING ERRCODE = '42501';
  END IF;

  v_seller := p_seller;
  IF NOT public.crm_can_manage_company(p_company) THEN
    v_seller := v_uid;
  END IF;

  SELECT co.timezone INTO v_tz FROM public.companies co WHERE co.id = p_company;
  v_tz := COALESCE(v_tz, 'America/Fortaleza');

  SELECT count(*)::int INTO v_atendimentos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'atendimento'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  SELECT count(*)::int INTO v_prospeccoes
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.created_at >= v_start AND p.created_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
     AND (
       v_stage IS NULL
       OR (v_stage = 'perdidas' AND p.status IN ('perdido', 'sem_interesse'))
       OR p.status::text = v_stage
     );

  SELECT count(*)::int INTO v_convertidos
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.status = 'convertido'
     AND p.converted_at >= v_start AND p.converted_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type);

  SELECT count(*)::int INTO v_perdidas
    FROM public.crm_prospects p
    LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
   WHERE p.company_id = p_company
     AND p.status IN ('perdido', 'sem_interesse')
     AND p.lost_at >= v_start AND p.lost_at < v_end
     AND (v_seller IS NULL OR p.owner_id = v_seller)
     AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type);

  SELECT count(*)::int INTO v_compromissos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind IN ('agendamento', 'follow_up')
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR (v_status = 'pendente' AND si.status NOT IN ('concluido', 'cancelado')
           AND (si.scheduled_at IS NULL OR si.scheduled_at > now()))
       OR (v_status = 'vencido' AND si.status NOT IN ('concluido', 'cancelado')
           AND si.scheduled_at <= now())
       OR (v_status = 'concluido' AND si.status = 'concluido')
       OR (v_status = 'cancelado' AND si.status = 'cancelado')
       OR si.status::text = v_status
     );

  SELECT count(*)::int INTO v_vencidos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind IN ('agendamento', 'follow_up')
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND si.scheduled_at <= now()
     AND si.status NOT IN ('concluido', 'cancelado')
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR v_status IN ('pendente', 'vencido')
       OR si.status::text = v_status
     );

  SELECT count(*)::int INTO v_fu_concluidos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  SELECT count(*)::int INTO v_fu_cumpridos
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.status = 'concluido'
     AND si.completed_at >= v_start AND si.completed_at < v_end
     AND si.scheduled_at IS NOT NULL
     AND (si.completed_at AT TIME ZONE v_tz)::date <= (si.scheduled_at AT TIME ZONE v_tz)::date
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel);

  SELECT count(*)::int INTO v_fu_pendentes
    FROM public.service_interactions si
   WHERE si.company_id = p_company
     AND si.record_kind = 'follow_up'
     AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
     AND si.status NOT IN ('concluido', 'cancelado')
     AND (v_seller IS NULL OR si.assigned_to = v_seller)
     AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
     AND (v_channel IS NULL OR si.channel::text = v_channel)
     AND (
       v_status IS NULL
       OR v_status IN ('pendente', 'vencido')
       OR si.status::text = v_status
     );

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.nome), '[]'::jsonb) INTO v_ranking
  FROM (
    WITH att AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind = 'atendimento'
         AND si.status = 'concluido'
         AND si.completed_at >= v_start AND si.completed_at < v_end
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    fu AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind = 'follow_up'
         AND si.status = 'concluido'
         AND si.completed_at >= v_start AND si.completed_at < v_end
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    venc AS (
      SELECT si.assigned_to AS user_id, count(*)::int AS n
        FROM public.service_interactions si
       WHERE si.company_id = p_company
         AND si.record_kind IN ('agendamento', 'follow_up')
         AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
         AND si.scheduled_at <= now()
         AND si.status NOT IN ('concluido', 'cancelado')
         AND (v_seller IS NULL OR si.assigned_to = v_seller)
         AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
         AND (v_channel IS NULL OR si.channel::text = v_channel)
       GROUP BY 1
    ),
    pr AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.created_at >= v_start AND p.created_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    ),
    cv AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.status = 'convertido'
         AND p.converted_at >= v_start AND p.converted_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    ),
    pd AS (
      SELECT p.owner_id AS user_id, count(*)::int AS n
        FROM public.crm_prospects p
        LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
       WHERE p.company_id = p_company
         AND p.status IN ('perdido', 'sem_interesse')
         AND p.lost_at >= v_start AND p.lost_at < v_end
         AND (v_seller IS NULL OR p.owner_id = v_seller)
         AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
       GROUP BY 1
    )
    SELECT
      s.user_id,
      s.name AS nome,
      COALESCE(s.seller_type, 'interno') AS tipo,
      COALESCE(att.n, 0) AS atendimentos_realizados,
      COALESCE(pr.n, 0) AS prospeccoes_realizadas,
      COALESCE(fu.n, 0) AS followups_realizados,
      COALESCE(cv.n, 0) AS clientes_convertidos,
      COALESCE(pd.n, 0) AS oportunidades_perdidas,
      COALESCE(venc.n, 0) AS compromissos_vencidos,
      CASE
        WHEN (COALESCE(cv.n, 0) + COALESCE(pd.n, 0)) > 0
          THEN round((100.0 * COALESCE(cv.n, 0)) / (COALESCE(cv.n, 0) + COALESCE(pd.n, 0)), 1)
        ELSE 0
      END AS taxa_conversao
    FROM public.crm_company_sellers(p_company) s
    LEFT JOIN att ON att.user_id = s.user_id
    LEFT JOIN fu ON fu.user_id = s.user_id
    LEFT JOIN venc ON venc.user_id = s.user_id
    LEFT JOIN pr ON pr.user_id = s.user_id
    LEFT JOIN cv ON cv.user_id = s.user_id
    LEFT JOIN pd ON pd.user_id = s.user_id
    WHERE (v_seller IS NULL OR s.user_id = v_seller)
      AND (v_seller_type IS NULL OR s.seller_type = v_seller_type)
  ) x;

  SELECT jsonb_build_object(
    'atendimentos_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (si.completed_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind = 'atendimento'
             AND si.status = 'concluido'
             AND si.completed_at >= v_start AND si.completed_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'prospeccoes_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (p.created_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.crm_prospects p
            LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
           WHERE p.company_id = p_company
             AND p.created_at >= v_start AND p.created_at < v_end
             AND (v_seller IS NULL OR p.owner_id = v_seller)
             AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'conversoes_por_dia', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (p.converted_at AT TIME ZONE v_tz)::date::text AS dia, count(*)::int AS total
            FROM public.crm_prospects p
            LEFT JOIN public.crm_seller_profiles sp ON sp.user_id = p.owner_id
           WHERE p.company_id = p_company
             AND p.status = 'convertido'
             AND p.converted_at >= v_start AND p.converted_at < v_end
             AND (v_seller IS NULL OR p.owner_id = v_seller)
             AND (v_seller_type IS NULL OR COALESCE(p.seller_type, sp.seller_type) = v_seller_type)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'atendimentos_por_canal', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.total DESC, x.canal)
        FROM (
          SELECT si.channel::text AS canal, count(*)::int AS total
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind = 'atendimento'
             AND si.status = 'concluido'
             AND si.completed_at >= v_start AND si.completed_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb),
    'vencidos_versus_concluidos', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.dia)
        FROM (
          SELECT (si.scheduled_at AT TIME ZONE v_tz)::date::text AS dia,
                 count(*) FILTER (WHERE si.status = 'concluido')::int AS concluidos,
                 count(*) FILTER (
                   WHERE si.status NOT IN ('concluido', 'cancelado')
                     AND si.scheduled_at <= now()
                 )::int AS vencidos
            FROM public.service_interactions si
           WHERE si.company_id = p_company
             AND si.record_kind IN ('agendamento', 'follow_up')
             AND si.scheduled_at >= v_start AND si.scheduled_at < v_end
             AND (v_seller IS NULL OR si.assigned_to = v_seller)
             AND (v_seller_type IS NULL OR si.seller_type = v_seller_type)
             AND (v_channel IS NULL OR si.channel::text = v_channel)
           GROUP BY 1
        ) x
      ), '[]'::jsonb)
  ) INTO v_series;

  SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.nome), '[]'::jsonb) INTO v_produtividade
  FROM (
    SELECT
      r->>'nome' AS nome,
      COALESCE((r->>'atendimentos_realizados')::int, 0) AS atendimentos,
      COALESCE((r->>'followups_realizados')::int, 0) AS followups
    FROM jsonb_array_elements(v_ranking) r
  ) x;

  v_kpis := jsonb_build_object(
    'total_atendimentos', v_atendimentos,
    'total_prospeccoes', v_prospeccoes,
    'clientes_convertidos', v_convertidos,
    'oportunidades_perdidas', v_perdidas,
    'compromissos_vencidos', v_vencidos,
    'followups_concluidos', v_fu_concluidos,
    'followups_pendentes', v_fu_pendentes,
    'taxa_conversao', CASE
      WHEN (v_convertidos + v_perdidas) > 0
        THEN round((100.0 * v_convertidos) / (v_convertidos + v_perdidas), 1)
      ELSE 0
    END
  );

  v_qualidade := jsonb_build_object(
    'indice_conversao', CASE
      WHEN (v_convertidos + v_perdidas) > 0
        THEN round((100.0 * v_convertidos) / (v_convertidos + v_perdidas), 1)
      ELSE 0
    END,
    'indice_cumprimento_retornos', CASE
      WHEN v_fu_concluidos > 0
        THEN round((100.0 * v_fu_cumpridos) / v_fu_concluidos, 1)
      ELSE 0
    END,
    'indice_pendencias_vencidas', CASE
      WHEN v_compromissos > 0
        THEN round((100.0 * v_vencidos) / v_compromissos, 1)
      ELSE 0
    END,
    'base_calculo', jsonb_build_object(
      'oportunidades_encerradas', v_convertidos + v_perdidas,
      'followups_concluidos', v_fu_concluidos,
      'followups_concluidos_no_prazo', v_fu_cumpridos,
      'compromissos_periodo', v_compromissos,
      'compromissos_vencidos', v_vencidos
    )
  );

  RETURN jsonb_build_object(
    'periodo', jsonb_build_object('inicio', v_start, 'fim', v_end),
    'filtros', jsonb_build_object(
      'vendedor', v_seller,
      'tipo_vendedor', v_seller_type,
      'canal', v_channel,
      'situacao', v_status,
      'etapa', v_stage
    ),
    'kpis', v_kpis,
    'qualidade', v_qualidade,
    'ranking', v_ranking,
    'series', v_series || jsonb_build_object('produtividade_por_vendedor', v_produtividade)
  );
END $$;
REVOKE ALL ON FUNCTION public.crm_management_dashboard(uuid, timestamptz, timestamptz, uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crm_management_dashboard(uuid, timestamptz, timestamptz, uuid, text, text, text, text) TO authenticated, service_role;
