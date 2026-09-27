-- Corrige price_lists com adjustment_percent negativo
-- Garante que o sinal vem apenas do adjustment_type, não do valor
UPDATE price_lists
SET adjustment_percent = ABS(adjustment_percent)
WHERE adjustment_percent < 0;
