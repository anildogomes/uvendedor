-- -------------------------------------------------------------
-- Mascaramento de precos no carrinho da loja virtual
--
-- Complementa `20261209130000_loja_catalogo_mascarado.sql`:
-- quando a distribuidora marca a loja como privada
-- (`visibilidade_precos = 'privada'`), o carrinho do visitante tambem
-- nao pode devolver valores: `unit_price` e `line_total` voltam NULL
-- para quem nao tem acesso 'aprovado' em `acessos_loja`.
--
-- O valor do pedido nunca vem do navegador: `b2b_create_order` recalcula
-- os precos no servidor, entao mascarar aqui nao altera o pedido final.
-- -------------------------------------------------------------

DROP FUNCTION IF EXISTS public.b2b_cart_get(uuid);

CREATE OR REPLACE FUNCTION public.b2b_cart_get(p_company_id uuid)
RETURNS TABLE (
  cart_id uuid,
  product_id uuid,
  name text,
  sku text,
  image_url text,
  stock numeric,
  hidden boolean,
  quantity integer,
  unit_price numeric,
  line_total numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile      uuid;
  v_cart         uuid;
  v_mostrar_preco boolean;
BEGIN
  v_profile := public.b2b_require_approved_relationship(p_company_id);

  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1;

  IF v_cart IS NULL THEN
    RETURN;
  END IF;

  -- Regra de preco da loja (mascarada no banco).
  v_mostrar_preco := public.loja_preco_visivel(p_company_id);

  RETURN QUERY
  WITH itens AS (
    SELECT ci.product_id,
           ci.quantity,
           p.name,
           p.sku,
           p.image_url,
           p.stock,
           p.hidden
      FROM public.buyer_cart_items ci
      JOIN public.products p ON p.id = ci.product_id
     WHERE ci.cart_id = v_cart
       AND p.company_id = p_company_id
  )
  SELECT v_cart,
         i.product_id,
         i.name,
         i.sku,
         i.image_url,
         i.stock,
         i.hidden,
         i.quantity,
         CASE
           WHEN v_mostrar_preco THEN public.b2b_effective_price(p_company_id, v_profile, i.product_id)
           ELSE NULL
         END,
         CASE
           WHEN v_mostrar_preco
             THEN round(public.b2b_effective_price(p_company_id, v_profile, i.product_id) * i.quantity, 2)
           ELSE NULL
         END
    FROM itens i
   ORDER BY i.product_id;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_cart_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_cart_get(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_cart_get(uuid) IS
  'Carrinho aberto do lojista na distribuidora, com preco unitario e total da linha calculados no servidor (mascarados quando a loja tem precos privados).';
