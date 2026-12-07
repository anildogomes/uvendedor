-- =========================================================
-- Parte 1 — enums (executar primeiro)
-- Gerado por scripts/build-crm-install.mjs — não edite à mão.
-- Fonte: supabase/migrations/
--
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run"
-- (uma execução por parte, na ordem 01 → 02 → 03).
-- =========================================================
-- ---------- 20261206120000_crm_commercial_enums.sql ----------
-- =========================================================
-- CRM Comercial (Agendamentos) — Novos valores de enum
--
-- Este arquivo existe sozinho (sem uso dos valores no mesmo
-- arquivo) porque o Postgres não permite usar um valor recém
-- adicionado a um enum dentro da mesma transação que o adiciona.
-- Todas as demais alterações do módulo ficam na migration seguinte.
-- =========================================================

-- Canal de atendimento (independente do perfil do vendedor).
ALTER TYPE public.service_channel ADD VALUE IF NOT EXISTS 'redes_sociais';
ALTER TYPE public.service_channel ADD VALUE IF NOT EXISTS 'presencial';

-- Situações adicionais do compromisso.
ALTER TYPE public.service_status ADD VALUE IF NOT EXISTS 'cancelado';

-- Tipo do registro: atendimento a cliente ativo ou prospecção.
ALTER TYPE public.service_type ADD VALUE IF NOT EXISTS 'atendimento';

-- Resultados do contato.
ALTER TYPE public.service_result ADD VALUE IF NOT EXISTS 'contato_realizado';
ALTER TYPE public.service_result ADD VALUE IF NOT EXISTS 'nao_conseguiu_contato';
ALTER TYPE public.service_result ADD VALUE IF NOT EXISTS 'solicitou_cotacao';
ALTER TYPE public.service_result ADD VALUE IF NOT EXISTS 'retornar_depois';

-- ---------- 20261206127000_crm_commercial_classifications.sql ----------
-- =========================================================
-- CRM Comercial — CLASSIFICAÇÕES (§4), parte 1: valores de enum
--
-- A nomenclatura do projeto (português) foi preservada. As
-- classificações pedidas na especificação são atendidas pelos
-- enums e domínios já existentes:
--
--   INTERNAL / EXTERNAL              -> seller_type ('interno'|'externo')
--   WHATSAPP / PHONE / SOCIAL_MEDIA  -> channel (service_channel)
--   / IN_PERSON
--   COMPANY / CUSTOMER_LOCATION      -> visit_location ('empresa'|'cliente')
--   CUSTOMER_SERVICE / PROSPECTING   -> type (service_type)
--   / FOLLOW_UP / AFTER_SALES
--   SCHEDULED / COMPLETED / OVERDUE  -> status (service_status)
--   / RESCHEDULED / CANCELLED
--   CONTACT_SUCCESSFUL / NO_RESPONSE -> result (service_result)
--   / CONTACT_FAILED / INTERESTED
--   / QUOTATION_REQUESTED /
--   NEGOTIATION / SALE_COMPLETED /
--   NO_INTEREST / RETURN_LATER
--
-- Esta migration roda em transação própria: os valores novos de
-- enum só ficam visíveis para as transações seguintes (a view
-- `crm_classifications`, criada na migration 20261206128000, já
-- os enxerga).
-- =========================================================

-- Pós-venda (AFTER_SALES) e retorno programado (FOLLOW_UP).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'service_type' AND e.enumlabel = 'pos_venda'
  ) THEN
    ALTER TYPE public.service_type ADD VALUE 'pos_venda';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'service_type' AND e.enumlabel = 'retorno'
  ) THEN
    ALTER TYPE public.service_type ADD VALUE 'retorno';
  END IF;

  -- Situações derivadas continuam NÃO sendo gravadas no registro;
  -- 'reagendado' fica disponível para marcação explícita.
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
    WHERE t.typname = 'service_status' AND e.enumlabel = 'reagendado'
  ) THEN
    ALTER TYPE public.service_status ADD VALUE 'reagendado';
  END IF;
END $$;
