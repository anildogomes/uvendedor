DROP TRIGGER IF EXISTS guard_customer_price_list_trigger ON public.customers;
DROP FUNCTION IF EXISTS public.guard_customer_price_list();
DELETE FROM vault.secrets WHERE name IN ('uvendedor-weekly-snapshots','uvendedor-cleanup-snapshots');
-- The broad item policy already provides the original member permissions, without duplicates.
DROP POLICY IF EXISTS "quote_items_insert" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_update" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_delete" ON public.quote_items;
DROP POLICY IF EXISTS "quote_items_select" ON public.quote_items;