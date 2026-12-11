-- =====================================================================
-- Portal B2B Multidistribuidora — diagnóstico da Etapa 2
-- SOMENTE LEITURA. Pode ser executado quantas vezes quiser.
-- =====================================================================

-- 1. Tabelas do portal B2B -------------------------------------------
SELECT c.relname AS tabela,
       c.relrowsecurity AS rls_habilitado,
       c.relrowsecurity AND (c.relforcerowsecurity) AS rls_forcado
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname IN ('customer_profiles', 'distributor_customers',
                     'distributor_customer_status_history')
 ORDER BY c.relname;

-- 2. Colunas dos objetos do portal -----------------------------------
SELECT table_name, column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public'
   AND table_name IN ('customer_profiles', 'distributor_customers',
                      'distributor_customer_status_history')
 ORDER BY table_name, ordinal_position;

-- 3. Enum de status ---------------------------------------------------
SELECT t.typname, e.enumlabel, e.enumsortorder
  FROM pg_type t
  JOIN pg_enum e ON e.enumtypid = t.oid
  JOIN pg_namespace n ON n.oid = t.typnamespace
 WHERE n.nspname = 'public'
   AND t.typname = 'distributor_customer_status'
 ORDER BY e.enumsortorder;

-- 4. Policies criadas -------------------------------------------------
SELECT tablename, policyname, cmd, roles, qual, with_check
  FROM pg_policies
 WHERE schemaname = 'public'
   AND tablename IN ('customer_profiles', 'distributor_customers',
                     'distributor_customer_status_history')
 ORDER BY tablename, cmd, policyname;

-- 5. Constraints (unicidade e checks) --------------------------------
SELECT conrelid::regclass AS tabela, conname, contype, pg_get_constraintdef(oid) AS definicao
  FROM pg_constraint
 WHERE conrelid IN ('public.customer_profiles'::regclass,
                    'public.distributor_customers'::regclass,
                    'public.distributor_customer_status_history'::regclass)
 ORDER BY conrelid::regclass::text, conname;

-- 6. Índices ----------------------------------------------------------
SELECT c.relname AS tabela, i.relname AS indice, pg_get_indexdef(x.indexrelid) AS definicao
  FROM pg_index x
  JOIN pg_class c ON c.oid = x.indrelid
  JOIN pg_class i ON i.oid = x.indexrelid
 WHERE c.relname IN ('customer_profiles', 'distributor_customers',
                     'distributor_customer_status_history')
 ORDER BY c.relname, i.relname;

-- 7. Funções b2b_* ----------------------------------------------------
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS argumentos,
       p.prosecdef AS security_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname LIKE 'b2b_%'
 ORDER BY p.proname;

-- 8. Views ------------------------------------------------------------
SELECT c.relname AS view, c.reloptions
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
   AND c.relname LIKE 'b2b_%'
 ORDER BY c.relname;

-- 9. Estado dos dados -------------------------------------------------
SELECT 'perfis globais' AS objeto, count(*)::text AS total FROM public.customer_profiles
UNION ALL SELECT 'relacionamentos', count(*)::text FROM public.distributor_customers
UNION ALL SELECT 'historico', count(*)::text FROM public.distributor_customer_status_history
UNION ALL SELECT 'clientes reconciliados', count(*)::text FROM public.customers WHERE customer_profile_id IS NOT NULL
UNION ALL SELECT 'clientes nao reconciliados', count(*)::text FROM public.customers WHERE customer_profile_id IS NULL;

-- 10. Status dos relacionamentos --------------------------------------
SELECT status, count(*)::text AS total
  FROM public.distributor_customers
 GROUP BY status
 ORDER BY status;
