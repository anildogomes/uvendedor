-- =========================================================
-- Verificação do controle de acesso da loja virtual
-- Gerado por scripts/build-store-access-install.mjs — não edite à mão.
-- SOMENTE LEITURA: não altera nada. Pode rodar quantas vezes for.
-- =========================================================

-- 1. As colunas do recurso (modo de acesso e tipo da loja) existem?
SELECT
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'companies'
       AND column_name = 'store_access_mode'
  ) AS coluna_store_access_mode_existe,
  EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'companies'
       AND column_name = 'store_type'
  ) AS coluna_store_type_existe;

-- 2. As funções do recurso existem?
SELECT p.proname AS funcao, p.prosecdef AS security_definer
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public'
   AND p.proname IN (
     'b2b_store_access_mode',
     'b2b_store_access_granted',
     'b2b_store_catalog_visible',
     'b2b_can_manage_store_access',
     'b2b_set_store_access_mode',
     'b2b_store_type',
     'b2b_store_private_access_granted',
     'b2b_set_store_type'
   )
 ORDER BY p.proname;

-- 3. As policies do catálogo restrito existem?
SELECT tablename, policyname
  FROM pg_policies
 WHERE schemaname = 'public'
   AND policyname IN (
     'b2b_visitantes_leem_catalogo_publico',
     'b2b_usuarios_leem_catalogo_publico_com_preco_publicado',
     'b2b_membros_leem_produtos_da_propria_empresa',
     'Read storefront sections of enabled stores',
     'Read brand logos of active companies',
     'Store visitors read active categories',
     'Store visitors read category assignments',
     'b2b_visitantes_registram_demanda_publica',
     'Store visitors register demands'
   )
 ORDER BY tablename, policyname;

-- 4. A view do catálogo público e o trigger de guarda existem?
SELECT to_regclass('public.store_catalog_public') AS view_store_catalog_public;

SELECT tgname AS trigger, tgrelid::regclass AS tabela
  FROM pg_trigger
 WHERE NOT tgisinternal
   AND tgname IN ('protect_company_store_access_mode', 'protect_company_store_type');

-- 5. Modo de acesso e tipo atuais de cada distribuidora
SELECT id, name, store_access_mode, store_type
  FROM public.companies
 ORDER BY name;

-- 6. Todas as empresas devem estar em 'public' ou 'approval' (modo) e
--    'public' ou 'private' (tipo)
SELECT store_access_mode, store_type, count(*) AS empresas
  FROM public.companies
 GROUP BY store_access_mode, store_type
 ORDER BY store_access_mode, store_type;
