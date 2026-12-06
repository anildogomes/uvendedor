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
