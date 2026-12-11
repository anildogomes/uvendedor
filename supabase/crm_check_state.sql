-- =========================================================
-- Diagnóstico: o que do CRM Comercial já existe no banco
-- =========================================================
-- SOMENTE LEITURA — não altera nada. Pode ser executado
-- quantas vezes for preciso.
--
-- Use este script para saber QUAL migration do CRM ainda falta
-- aplicar no projeto Supabase (as 14 migrations do módulo estão
-- em supabase/migrations/20261206120000 … 20261206160000).
--
-- Observação: cada migration deve ser executada em uma ÚNICA
-- execução própria (um "Run" por arquivo), porque
-- `ALTER TYPE … ADD VALUE` não pode ter o novo valor usado na
-- mesma transação — e o SQL Editor executa o script colado em
-- uma transação única.
-- =========================================================

-- 1. Objetos que o módulo precisa (tabelas, views e funções)
WITH esperados(nome, tipo) AS (
  VALUES
    ('service_interactions',            'tabela'),
    ('service_interaction_history',     'tabela'),
    ('crm_seller_profiles',             'tabela'),
    ('crm_prospects',                   'tabela'),
    ('crm_prospect_history',            'tabela'),
    ('crm_notifications',               'tabela'),
    ('crm_classifications',             'view'),
    ('crm_enum_label',                  'função'),
    ('crm_insert_interaction',          'função'),
    ('crm_create_appointment',          'função'),
    ('crm_register_contact',            'função'),
    ('crm_update_appointment',          'função'),
    ('crm_reschedule_appointment',      'função'),
    ('crm_cancel_appointment',          'função'),
    ('crm_create_prospect',             'função'),
    ('crm_update_prospect',             'função'),
    ('crm_set_prospect_stage',          'função'),
    ('crm_convert_prospect',            'função'),
    ('crm_link_prospect_customer',      'função'),
    ('crm_sync_alerts',                 'função'),
    ('crm_alerts_center',               'função'),
    ('crm_alerts',                      'função'),
    ('crm_set_alert_viewed',            'função'),
    ('crm_management_dashboard',        'função'),
    ('crm_company_sellers',             'função'),
    ('crm_period_bounds',               'função'),
    ('crm_link_origin',                 'função'),
    ('crm_set_seller_profile',          'função'),
    ('crm_log_permission_change',       'função')
)
SELECT
  e.nome                                        AS objeto,
  e.tipo,
  CASE
    WHEN e.tipo = 'tabela' AND to_regclass('public.' || e.nome) IS NOT NULL THEN 'OK'
    WHEN e.tipo = 'view'   AND to_regclass('public.' || e.nome) IS NOT NULL THEN 'OK'
    WHEN e.tipo = 'função' AND EXISTS (
          SELECT 1 FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE n.nspname = 'public' AND p.proname = e.nome
        ) THEN 'OK'
    ELSE 'FALTA'
  END                                           AS situacao
FROM esperados e
ORDER BY e.tipo, e.nome;

-- 2. Valores de enum já disponíveis
SELECT t.typname AS enum, string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) AS valores
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
JOIN pg_enum e ON e.enumtypid = t.oid
WHERE n.nspname = 'public'
  AND t.typname IN ('service_status', 'service_type', 'service_channel', 'service_result', 'crm_prospect_status')
GROUP BY t.typname
ORDER BY t.typname;

-- 3. Colunas novas esperadas em service_interactions / histórico
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
       (table_name = 'service_interactions'
        AND column_name IN ('record_kind','prospect_id','seller_type','visit_location','objective','result_notes','follow_up_of','cancel_reason','rescheduled_at','reschedule_reason'))
    OR (table_name = 'service_interaction_history' AND column_name IN ('previous_values','new_values'))
    OR (table_name = 'crm_prospects' AND column_name IN ('document','email','state','address','seller_type','opportunity','loss_reason','converted_at'))
  )
ORDER BY table_name, column_name;

-- 4. Últimas migrations registradas (compare com a lista do CRM)
SELECT version FROM supabase_migrations.schema_migrations
ORDER BY version DESC LIMIT 15;

-- 5. Privilegios de leitura em `public.companies`
--    O acesso é concedido por COLUNA (pg_attribute.attacl): a tabela não
--    tem SELECT de nível de tabela para anon/authenticated. Uma coluna sem
--    privilégio faz a consulta falhar com "permission denied for table
--    companies" (o erro aparece no nível da tabela mesmo sendo de coluna).
SELECT
  a.attname AS coluna,
  CASE
    WHEN a.attacl::text LIKE '%authenticated=r%' THEN 'OK (authenticated)'
    ELSE 'FALTA (authenticated)'
  END AS situacao
FROM pg_attribute a
WHERE a.attrelid = 'public.companies'::regclass
  AND a.attnum > 0
  AND NOT a.attisdropped
  AND a.attname IN ('id','name','slug','whatsapp_number','logo_url','timezone','tax_id','legal_name')
ORDER BY a.attnum;
