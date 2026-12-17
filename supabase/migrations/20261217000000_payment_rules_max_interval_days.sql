-- Limite máximo de intervalo (dias) entre parcelas para pagamentos acima de 1x.
ALTER TABLE public.payment_rules
  ADD COLUMN IF NOT EXISTS max_interval_days integer NOT NULL DEFAULT 0;
