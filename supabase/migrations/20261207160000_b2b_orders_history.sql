-- =============================================================================
-- ETAPA 6 — PEDIDOS B2B E HISTÓRICO DE COMPRAS
-- =============================================================================
-- O QUE ESTA MIGRATION ENTREGA
--   1) SNAPSHOT IMUTÁVEL do pedido B2B (itens, SKU, descrição, quantidade,
--      preço unitário confirmado, desconto aplicado, subtotal) e das condições
--      comerciais confirmadas, gravados apenas na finalização.
--   2) DOMÍNIO DE STATUS do pedido B2B: Enviado -> Recebido -> Em análise ->
--      Aprovado -> Separação -> Faturado -> Enviado para entrega -> Concluído
--      (+ Cancelado), adaptado ao fluxo comercial já existente no CRM.
--   3) HISTÓRICO DE STATUS com o RESPONSÁVEL por cada alteração, escrito
--      exclusivamente por trigger (SECURITY DEFINER).
--   4) PORTAL DO LOJISTA ("Meus Pedidos"): leitura dos PRÓPRIOS pedidos de
--      TODAS as distribuidoras, com filtros e paginação no BANCO.
--   5) CRM DA DISTRIBUIDORA: cada empresa enxerga apenas os PRÓPRIOS pedidos
--      e pode conduzir o fluxo de status com permissão (`create_orders`).
--
-- REGRAS GARANTIDAS PELO BANCO
--   - Pedido B2B = `quotes` (origin='B2B', buyer_customer_profile_id) +
--     `quote_items`. NÃO há tabela nova de pedidos: nada foi duplicado.
--   - Após a confirmação, preço, quantidade, SKU, descrição, desconto e
--     subtotal de um item não podem ser alterados; o pedido não pode ser
--     excluído (hard delete) nem movido para a lixeira. Um pedido B2B é
--     CANCELADO, nunca apagado.
--   - Alterações posteriores no cadastro do produto NÃO alcançam pedidos
--     anteriores (o snapshot é congelado no banco).
--   - Pedidos B2B só podem ser criados pela finalização transacional do
--     carrinho (`b2b_create_order`): a API não cria pedidos B2B diretamente.
--   - O lojista só enxerga os próprios pedidos; a distribuidora só enxerga
--     os pedidos da própria empresa; ninguém enxerga pedidos de concorrentes.
--   - Duplicidade de finalização: mantida a trava de `buyer_cart_orders`
--     (uma linha por carrinho) dentro da mesma transação do pedido.
--   - Nenhuma mensagem é enviada por WhatsApp/e-mail automaticamente.
--
-- NOTA DE COMPATIBILIDADE
--   `quote_items.subtotal` pode ser coluna GENERATED (não aceita valor
--   explícito) ou coluna comum, dependendo do histórico do banco. Todos os
--   INSERTs são montados dinamicamente para funcionar nos dois casos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Colunas do snapshot imutável
-- -----------------------------------------------------------------------------
-- `base_price`: preço de tabela do produto no momento da compra.
-- `discount`  : desconto UNITÁRIO aplicado (base_price - preço confirmado).
-- `subtotal`  : quantity * price (já existente; permanece GENERATED quando
--                assim criado, por isso nunca é escrito explicitamente).
ALTER TABLE public.quote_items
  ADD COLUMN IF NOT EXISTS base_price numeric(12,2),
  ADD COLUMN IF NOT EXISTS discount numeric(12,2) NOT NULL DEFAULT 0;

-- `b2b_confirmed_at`: data e hora da confirmação (finalização).
-- `commercial_terms`: condições comerciais confirmadas (lista de preços,
--                     desconto total, condições de pagamento, moeda...).
ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS b2b_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS commercial_terms jsonb;

CREATE INDEX IF NOT EXISTS idx_quotes_b2b_profile_created
  ON public.quotes (buyer_customer_profile_id, created_at DESC)
  WHERE origin = 'B2B' AND buyer_customer_profile_id IS NOT NULL;

COMMENT ON COLUMN public.quote_items.base_price IS
  'Preço de tabela do produto no momento da compra (base do desconto aplicado).';
COMMENT ON COLUMN public.quote_items.discount IS
  'Desconto unitário aplicado no item no momento da compra (base_price - price).';
COMMENT ON COLUMN public.quotes.b2b_confirmed_at IS
  'Data e hora da confirmação do pedido B2B (finalização transacional).';
COMMENT ON COLUMN public.quotes.commercial_terms IS
  'Condições comerciais confirmadas no momento da finalização (snapshot imutável).';

-- -----------------------------------------------------------------------------
-- 2) Domínio de status (adaptado ao fluxo comercial existente)
-- -----------------------------------------------------------------------------
-- Mantidos do CRM: DRAFT, SENT, APPROVED, REJECTED, CONVERTED, CANCELED.
-- Acrescentados para o fluxo B2B: RECEIVED, IN_ANALYSIS, SEPARATION,
-- INVOICED, OUT_FOR_DELIVERY, COMPLETED.
ALTER TABLE public.quotes DROP CONSTRAINT IF EXISTS quotes_status_check;

ALTER TABLE public.quotes ADD CONSTRAINT quotes_status_check CHECK (
  status IN (
    'DRAFT', 'SENT', 'APPROVED', 'REJECTED', 'CONVERTED', 'CANCELED',
    'RECEIVED', 'IN_ANALYSIS', 'SEPARATION', 'INVOICED',
    'OUT_FOR_DELIVERY', 'COMPLETED'
  )
) NOT VALID;

-- -----------------------------------------------------------------------------
-- 3) Histórico de status (escrita exclusiva por trigger)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quote_status_history (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id              uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  company_id            uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  buyer_customer_profile_id uuid REFERENCES public.customer_profiles(id) ON DELETE SET NULL,
  previous_status       text,
  new_status            text NOT NULL,
  changed_by            uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_by_name       text,
  note                  text,
  created_at            timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.quote_status_history IS
  'Histórico de alterações de status dos pedidos, com o responsável. Escrita exclusivamente por trigger (SECURITY DEFINER); sem leitura anônima.';

CREATE INDEX IF NOT EXISTS idx_quote_status_history_quote_created
  ON public.quote_status_history (quote_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_quote_status_history_company_created
  ON public.quote_status_history (company_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.b2b_log_quote_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_actor_name text;
BEGIN
  -- Só entram no histórico as mudanças reais de status.
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT p.name::text
    INTO v_actor_name
    FROM public.profiles p
   WHERE p.id = auth.uid();

  INSERT INTO public.quote_status_history (
    quote_id,
    company_id,
    buyer_customer_profile_id,
    previous_status,
    new_status,
    changed_by,
    changed_by_name,
    note
  ) VALUES (
    NEW.id,
    NEW.company_id,
    NEW.buyer_customer_profile_id,
    CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END,
    NEW.status,
    auth.uid(),
    v_actor_name,
    CASE WHEN TG_OP = 'UPDATE' THEN NULL ELSE 'Pedido criado' END
  );

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_log_quote_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_log_quote_status() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_log_quote_status ON public.quotes;
CREATE TRIGGER trg_b2b_log_quote_status
  AFTER INSERT OR UPDATE OF status ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.b2b_log_quote_status();

-- RLS: leitura pela distribuidora da própria empresa e pelo lojista dono do
-- pedido. Sem escrita para `authenticated` (a trigger é a única autora).
ALTER TABLE public.quote_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "b2b_distribuidora_le_o_historico_dos_proprios_pedidos"
  ON public.quote_status_history;
CREATE POLICY "b2b_distribuidora_le_o_historico_dos_proprios_pedidos"
  ON public.quote_status_history FOR SELECT TO authenticated
  USING (public.b2b_is_distributor_member(company_id));

DROP POLICY IF EXISTS "b2b_lojista_le_o_historico_dos_proprios_pedidos"
  ON public.quote_status_history;
CREATE POLICY "b2b_lojista_le_o_historico_dos_proprios_pedidos"
  ON public.quote_status_history FOR SELECT TO authenticated
  USING (buyer_customer_profile_id = public.b2b_current_customer_profile());

REVOKE ALL ON public.quote_status_history FROM anon;
REVOKE ALL ON public.quote_status_history FROM authenticated;
GRANT SELECT ON public.quote_status_history TO authenticated;
GRANT ALL ON public.quote_status_history TO service_role;

-- -----------------------------------------------------------------------------
-- 4) Imutabilidade do pedido B2B confirmado
-- -----------------------------------------------------------------------------
-- O "pedido B2B confirmado" é um `quotes` com origin='B2B' e
-- buyer_customer_profile_id preenchido (nasce confirmado na finalização).
--
-- A flag `b2b.finalizing` é setada dentro da transação de finalização
-- (`b2b_create_order`). Ela permite gravar o pedido e seus itens; fora dela,
-- a API não cria nem altera pedidos B2B.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_finalizing_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(current_setting('b2b.finalizing', true), 'off') = 'on';
$$;
REVOKE ALL ON FUNCTION public.b2b_finalizing_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_finalizing_enabled() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.b2b_is_confirmed_b2b_order(p_quote_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.quotes q
     WHERE q.id = p_quote_id
       AND q.origin = 'B2B'
       AND q.buyer_customer_profile_id IS NOT NULL
  );
$$;
REVOKE ALL ON FUNCTION public.b2b_is_confirmed_b2b_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_is_confirmed_b2b_order(uuid) TO authenticated, service_role;

-- 4.1) Cabeçalho do pedido: valores, condições comerciais e identificação
--      congelados; exclusão (hard delete) e lixeira bloqueadas.
CREATE OR REPLACE FUNCTION public.b2b_protect_confirmed_quote()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.origin = 'B2B' AND OLD.buyer_customer_profile_id IS NOT NULL THEN
      RAISE EXCEPTION 'Pedido B2B confirmado nao pode ser excluido: o historico de compras e preservado. Use o cancelamento.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  -- Orcamentos e pedidos do CRM continuam editaveis.
  IF OLD.origin IS DISTINCT FROM 'B2B' OR OLD.buyer_customer_profile_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Pedido B2B nao pode mudar de origem nem perder o lojista vinculado.
  IF NEW.origin IS DISTINCT FROM OLD.origin
     OR NEW.buyer_customer_profile_id IS DISTINCT FROM OLD.buyer_customer_profile_id
     OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'Pedido B2B confirmado nao pode mudar de origem, de empresa ou de lojista.'
      USING ERRCODE = '42501';
  END IF;

  -- O status B2B tem fluxo proprio (recebido -> ... -> concluido/cancelado).
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('DRAFT', 'REJECTED', 'CONVERTED') THEN
    RAISE EXCEPTION 'Use o fluxo de status do pedido B2B (recebido, em analise, aprovado, separacao, faturado, envio, concluido ou cancelado).'
      USING ERRCODE = '42501';
  END IF;

  -- Valores e condicoes comerciais confirmados: imutaveis.
  IF NEW.total IS DISTINCT FROM OLD.total
     OR NEW.discount IS DISTINCT FROM OLD.discount
     OR NEW.installments IS DISTINCT FROM OLD.installments
     OR NEW.interval_days IS DISTINCT FROM OLD.interval_days
     OR NEW.expected_delivery IS DISTINCT FROM OLD.expected_delivery
     OR NEW.price_list_id IS DISTINCT FROM OLD.price_list_id
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
     OR NEW.customer_name IS DISTINCT FROM OLD.customer_name
     OR NEW.customer_company IS DISTINCT FROM OLD.customer_company
     OR NEW.number IS DISTINCT FROM OLD.number
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.b2b_confirmed_at IS DISTINCT FROM OLD.b2b_confirmed_at
     OR NEW.commercial_terms IS DISTINCT FROM OLD.commercial_terms
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'Pedido B2B confirmado e imutavel: valores e condicoes comerciais nao podem ser alterados.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_protect_confirmed_quote() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_protect_confirmed_quote() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_protect_confirmed_quote ON public.quotes;
CREATE TRIGGER trg_b2b_protect_confirmed_quote
  BEFORE UPDATE OR DELETE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.b2b_protect_confirmed_quote();

-- 4.2) Criacao de pedido B2B: somente pela finalizacao transacional.
CREATE OR REPLACE FUNCTION public.b2b_guard_b2b_quote_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
BEGIN
  IF NEW.origin = 'B2B' AND NOT public.b2b_finalizing_enabled() THEN
    RAISE EXCEPTION 'Pedidos B2B so podem ser criados pela finalizacao do carrinho.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_guard_b2b_quote_insert() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_guard_b2b_quote_insert() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_guard_b2b_quote_insert ON public.quotes;
CREATE TRIGGER trg_b2b_guard_b2b_quote_insert
  BEFORE INSERT ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.b2b_guard_b2b_quote_insert();

-- 4.3) Itens do pedido: snapshot imutavel.
--      Unica excecao: `product_id` pode ser ANULADO pelo ON DELETE SET NULL do
--      cadastro de produtos (o SKU/descricao/preco continuam congelados).
CREATE OR REPLACE FUNCTION public.b2b_protect_confirmed_quote_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public AS $$
DECLARE
  v_quote_id uuid;
  v_protected boolean;
BEGIN
  v_quote_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.quote_id ELSE NEW.quote_id END;

  v_protected := public.b2b_is_confirmed_b2b_order(v_quote_id);

  IF NOT v_protected THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Insercao de itens em pedido confirmado: somente na finalizacao.
    IF NOT public.b2b_finalizing_enabled() THEN
      RAISE EXCEPTION 'Nao e possivel adicionar itens a um pedido B2B confirmado.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Nao e possivel excluir itens de um pedido B2B confirmado.'
      USING ERRCODE = '42501';
  END IF;

  -- Reassociar o item a outro produto reescreveria o historico.
  IF NEW.product_id IS DISTINCT FROM OLD.product_id AND NEW.product_id IS NOT NULL THEN
    RAISE EXCEPTION 'Nao e possivel reassociar itens de um pedido B2B confirmado.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.quote_id IS DISTINCT FROM OLD.quote_id
     OR NEW.product_name IS DISTINCT FROM OLD.product_name
     OR NEW.product_sku IS DISTINCT FROM OLD.product_sku
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.price IS DISTINCT FROM OLD.price
     OR NEW.base_price IS DISTINCT FROM OLD.base_price
     OR NEW.discount IS DISTINCT FROM OLD.discount THEN
    RAISE EXCEPTION 'Itens de pedido B2B confirmado sao imutaveis.'
      USING ERRCODE = '42501';
  END IF;

  -- `subtotal` e gerado (quantity * price): so pode ser verificado quando a
  -- coluna NAO e generated (nesse caso precisa ser congelado tambem).
  IF NOT EXISTS (
    SELECT 1
      FROM pg_attribute a
     WHERE a.attrelid = 'public.quote_items'::regclass
       AND a.attname = 'subtotal'
       AND a.attgenerated <> ''
  ) THEN
    IF NEW.subtotal IS DISTINCT FROM OLD.subtotal THEN
      RAISE EXCEPTION 'Itens de pedido B2B confirmado sao imutaveis.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.b2b_protect_confirmed_quote_items() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_protect_confirmed_quote_items() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_b2b_protect_confirmed_quote_items ON public.quote_items;
CREATE TRIGGER trg_b2b_protect_confirmed_quote_items
  BEFORE INSERT OR UPDATE OR DELETE ON public.quote_items
  FOR EACH ROW EXECUTE FUNCTION public.b2b_protect_confirmed_quote_items();

-- -----------------------------------------------------------------------------
-- 5) Preço efetivo determinístico (mesma lista no carrinho e na finalização)
-- -----------------------------------------------------------------------------
-- A versão anterior resolvia a lista de preços com um `OR` + `LIMIT 1` sem
-- ordenação (resultado imprevisível quando o lojista tem lista própria e a
-- distribuidora tem lista padrão). Aqui a resolução é determinística:
-- lista do cadastro comercial vinculado -> lista padrão da distribuidora.
CREATE OR REPLACE FUNCTION public.b2b_effective_price(
  p_company_id uuid,
  p_customer_profile_id uuid,
  p_product_id uuid
)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH lst AS (
    SELECT pl.adjustment_type, pl.adjustment_percent
      FROM public.price_lists pl
     WHERE pl.id = (
             SELECT c.price_list_id
               FROM public.customers c
               JOIN public.distributor_customers dc
                 ON dc.linked_customer_id = c.id
                AND dc.company_id = p_company_id
                AND dc.customer_id = p_customer_profile_id
                AND dc.status = 'approved'
              LIMIT 1
           )
        OR pl.id = (
             SELECT pl2.id
               FROM public.price_lists pl2
              WHERE pl2.company_id = p_company_id
                AND pl2.is_default = true
              ORDER BY pl2.created_at
              LIMIT 1
           )
     ORDER BY
       CASE WHEN pl.id = (
              SELECT c2.price_list_id
                FROM public.customers c2
                JOIN public.distributor_customers dc2
                  ON dc2.linked_customer_id = c2.id
                 AND dc2.company_id = p_company_id
                 AND dc2.customer_id = p_customer_profile_id
                 AND dc2.status = 'approved'
                LIMIT 1
            ) THEN 0 ELSE 1 END,
       pl.created_at
     LIMIT 1
  )
  SELECT CASE
           WHEN l.adjustment_type IS NULL THEN p.price
           WHEN upper(l.adjustment_type) = 'INCREASE'
             THEN round(p.price * (1 + abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
           ELSE round(p.price * (1 - abs(COALESCE(l.adjustment_percent, 0)) / 100), 2)
         END
    FROM public.products p
    LEFT JOIN lst l ON true
   WHERE p.id = p_product_id
     AND p.company_id = p_company_id;
$$;
REVOKE ALL ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.b2b_effective_price(uuid, uuid, uuid) TO service_role;

-- -----------------------------------------------------------------------------
-- 6) Finalização transacional com snapshot imutável (b2b_create_order)
-- -----------------------------------------------------------------------------
-- A função já era transacional e idempotente (Etapa 5). Aqui ela passa a:
--   - marcar a transação como "finalizando" (permite gravar pedido/itens);
--   - validar distribuidora, produto, estoque e preço no servidor;
--   - resolver a lista de preços e o preço de tabela de cada item;
--   - gravar o pedido já com o TOTAL calculado (sem UPDATE posterior);
--   - gravar o snapshot de cada item (preço de tabela, preço confirmado,
--     desconto unitário) e as condições comerciais confirmadas;
--   - registrar data e hora da confirmação e o número do pedido.
CREATE OR REPLACE FUNCTION public.b2b_create_order(
  p_company_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS TABLE (
  quote_id uuid,
  number integer,
  total numeric,
  item_count integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile     uuid;
  v_customer    uuid;
  v_name        text;
  v_cart        uuid;
  v_quote       uuid;
  v_number      integer;
  v_total       numeric := 0;
  v_count       integer := 0;
  v_discount    numeric := 0;
  v_price_list  uuid;
  v_list_name   text;
  v_adj_type    text;
  v_adj_percent numeric;
  v_items       jsonb;
  r             record;
BEGIN
  -- 1) Usuario autenticado + 2) perfil global + 3) vinculo aprovado.
  --    (a funcao exige tambem que a distribuidora exista)
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticacao necessaria.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id) THEN
    RAISE EXCEPTION 'Distribuidora nao encontrada.' USING ERRCODE = '22023';
  END IF;

  v_profile := public.b2b_require_approved_relationship(p_company_id);

  -- Marca a transacao como finalizacao: as triggers de imutabilidade aceitam
  -- a criacao do pedido e dos itens somente dentro dela.
  PERFORM set_config('b2b.finalizing', 'on', true);

  -- Trava o carrinho aberto: duas finalizacoes simultaneas nao criam
  -- dois pedidos (a segunda espera o lock e cai na idempotencia).
  SELECT c.id INTO v_cart
    FROM public.buyer_carts c
   WHERE c.company_id = p_company_id
     AND c.customer_profile_id = v_profile
     AND c.status = 'open'
   LIMIT 1
   FOR UPDATE;

  IF v_cart IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.buyer_cart_items ci WHERE ci.cart_id = v_cart
  ) THEN
    -- Idempotencia: devolve o MESMO pedido em vez de criar outro.
    SELECT co.quote_id, co.total, co.item_count
      INTO v_quote, v_total, v_count
      FROM public.buyer_cart_orders co
     WHERE co.company_id = p_company_id
       AND co.customer_profile_id = v_profile
     ORDER BY co.created_at DESC
     LIMIT 1;

    IF v_quote IS NOT NULL THEN
      SELECT q.number INTO v_number FROM public.quotes q WHERE q.id = v_quote;
      RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
      RETURN;
    END IF;

    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  SELECT cp.name INTO v_name
    FROM public.customer_profiles cp
   WHERE cp.id = v_profile;

  SELECT dc.linked_customer_id INTO v_customer
    FROM public.distributor_customers dc
   WHERE dc.company_id = p_company_id
     AND dc.customer_id = v_profile
     AND dc.status = 'approved'
   LIMIT 1;

  -- Sem vinculo comercial (cadastro comercial) ainda reconciliado, usa o
  -- cadastro da propria distribuidora ja associado ao perfil global.
  IF v_customer IS NULL THEN
    SELECT c.id INTO v_customer
      FROM public.customers c
     WHERE c.company_id = p_company_id
       AND c.customer_profile_id = v_profile
     LIMIT 1;
  END IF;

  -- `quotes.customer_id` pode ser NOT NULL no banco existente: nesse caso o
  -- pedido so pode ser emitido com um cadastro comercial vinculado.
  IF v_customer IS NULL AND EXISTS (
    SELECT 1
      FROM pg_attribute a
     WHERE a.attrelid = 'public.quotes'::regclass
       AND a.attname = 'customer_id'
       AND a.attnotnull
  ) THEN
    RAISE EXCEPTION 'Lojista sem cadastro comercial vinculado nesta distribuidora: o pedido nao pode ser emitido.'
      USING ERRCODE = '22023';
  END IF;

  -- 4) Validacao de produtos, estoque e preco (revalidacao no servidor).
  --    O material e congelado em jsonb: o preco nao muda entre o calculo e a
  --    gravacao dos itens.
  SELECT jsonb_agg(
           jsonb_build_object(
             'product_id', ci.product_id,
             'quantity',    ci.quantity,
             'name',        p.name,
             'sku',         p.sku,
             'stock',       p.stock,
             'hidden',      p.hidden,
             'base_price',  p.price,
             'unit_price',  public.b2b_effective_price(p_company_id, v_profile, ci.product_id)
           )
           ORDER BY ci.created_at
         )
    INTO v_items
    FROM public.buyer_cart_items ci
    JOIN public.products p ON p.id = ci.product_id
   WHERE ci.cart_id = v_cart
     AND p.company_id = p_company_id;

  IF v_items IS NULL THEN
    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  FOR r IN
    SELECT * FROM jsonb_to_recordset(v_items) AS x(
      product_id uuid,
      quantity numeric,
      name text,
      sku text,
      stock numeric,
      hidden boolean,
      base_price numeric,
      unit_price numeric
    )
  LOOP
    IF r.hidden THEN
      RAISE EXCEPTION 'Produto indisponivel para compra: %', r.name USING ERRCODE = '22023';
    END IF;

    IF r.unit_price IS NULL THEN
      RAISE EXCEPTION 'Produto sem preco vigente no momento: %', r.name USING ERRCODE = '22023';
    END IF;

    IF r.stock IS NOT NULL AND r.stock < r.quantity THEN
      RAISE EXCEPTION 'Estoque insuficiente para % (disponivel: %, solicitado: %).',
        r.name, r.stock, r.quantity USING ERRCODE = '22023';
    END IF;

    v_total    := v_total + round(r.unit_price * r.quantity, 2);
    v_discount := v_discount + round(
      greatest(COALESCE(r.base_price, r.unit_price) - r.unit_price, 0) * r.quantity, 2
    );
    v_count    := v_count + 1;
  END LOOP;

  IF v_count = 0 THEN
    RAISE EXCEPTION 'Carrinho vazio.' USING ERRCODE = '22023';
  END IF;

  -- 6) Condicoes comerciais: lista de precos aplicada (mesma resolucao do
  --    preco efetivo) e condicoes de pagamento confirmadas.
  SELECT pl.id, pl.name, pl.adjustment_type, pl.adjustment_percent
    INTO v_price_list, v_list_name, v_adj_type, v_adj_percent
    FROM public.price_lists pl
   WHERE pl.id = (
           SELECT c.price_list_id
             FROM public.customers c
             JOIN public.distributor_customers dc
               ON dc.linked_customer_id = c.id
              AND dc.company_id = p_company_id
              AND dc.customer_id = v_profile
              AND dc.status = 'approved'
            LIMIT 1
         )
      OR pl.id = (
           SELECT pl2.id
             FROM public.price_lists pl2
            WHERE pl2.company_id = p_company_id
              AND pl2.is_default = true
            ORDER BY pl2.created_at
            LIMIT 1
         )
   ORDER BY
     CASE WHEN pl.id = (
            SELECT c2.price_list_id
              FROM public.customers c2
              JOIN public.distributor_customers dc2
                ON dc2.linked_customer_id = c2.id
               AND dc2.company_id = p_company_id
               AND dc2.customer_id = v_profile
               AND dc2.status = 'approved'
              LIMIT 1
          ) THEN 0 ELSE 1 END,
     pl.created_at
   LIMIT 1;

  -- 7) Calculo no backend + 8) criacao do pedido + 9) criacao dos itens
  --    + 10) numero + 11) data e hora + 12) conversao do carrinho.
  v_number := public.b2b_next_quote_number(p_company_id);

  INSERT INTO public.quotes (
    company_id,
    customer_id,
    customer_name,
    customer_company,
    number,
    status,
    origin,
    total,
    discount,
    installments,
    interval_days,
    notes,
    price_list_id,
    buyer_customer_profile_id,
    b2b_confirmed_at,
    commercial_terms
  )
  VALUES (
    p_company_id,
    v_customer,
    COALESCE(v_name, 'Cliente B2B'),
    NULL,
    v_number,
    'SENT',
    'B2B',
    v_total,
    0,
    1,
    30,
    p_notes,
    v_price_list,
    v_profile,
    now(),
    jsonb_build_object(
      'price_list_id', v_price_list,
      'price_list_name', v_list_name,
      'price_list_adjustment', v_adj_type,
      'price_list_adjustment_percent', v_adj_percent,
      'discount_total', v_discount,
      'installments', 1,
      'interval_days', 30,
      'expected_delivery', NULL,
      'currency', 'BRL',
      'confirmed_at', now(),
      'confirmed_by', auth.uid()::text
    )
  )
  RETURNING id INTO v_quote;

  -- Itens: snapshot do produto, SKU, descricao, quantidade, preco unitario
  -- confirmado, desconto aplicado e subtotal.
  FOR r IN
    SELECT * FROM jsonb_to_recordset(v_items) AS x(
      product_id uuid,
      quantity numeric,
      name text,
      sku text,
      stock numeric,
      hidden boolean,
      base_price numeric,
      unit_price numeric
    )
  LOOP
    IF EXISTS (
      SELECT 1
        FROM pg_attribute a
       WHERE a.attrelid = 'public.quote_items'::regclass
         AND a.attname = 'subtotal'
         AND a.attgenerated <> ''
    ) THEN
      EXECUTE 'INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price, base_price, discount)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)'
        USING v_quote, r.product_id, r.name, r.sku, r.quantity, r.unit_price,
              r.base_price,
              round(greatest(COALESCE(r.base_price, r.unit_price) - r.unit_price, 0), 2);
    ELSE
      INSERT INTO public.quote_items (quote_id, product_id, product_name, product_sku, quantity, price, subtotal, base_price, discount)
      VALUES (v_quote, r.product_id, r.name, r.sku, r.quantity, r.unit_price,
              round(r.unit_price * r.quantity, 2),
              r.base_price,
              round(greatest(COALESCE(r.base_price, r.unit_price) - r.unit_price, 0), 2));
    END IF;
  END LOOP;

  -- Registro da conversao (uma linha por carrinho: trava de idempotencia).
  INSERT INTO public.buyer_cart_orders (
    cart_id, quote_id, company_id, customer_profile_id, total, item_count
  )
  VALUES (v_cart, v_quote, p_company_id, v_profile, v_total, v_count)
  ON CONFLICT (cart_id) DO NOTHING;

  -- Carrinho convertido.
  UPDATE public.buyer_carts
     SET status = 'converted',
         updated_at = now()
   WHERE id = v_cart;

  -- Novo carrinho vazio para a proxima compra (o indice unico garante 1 aberto).
  INSERT INTO public.buyer_carts (company_id, customer_profile_id)
  SELECT p_company_id, v_profile
   WHERE NOT EXISTS (
     SELECT 1 FROM public.buyer_carts c2
      WHERE c2.company_id = p_company_id
        AND c2.customer_profile_id = v_profile
        AND c2.status = 'open'
   );

  RETURN QUERY SELECT v_quote, v_number, v_total, v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_create_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.b2b_create_order(uuid, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_create_order(uuid, text) IS
  'Finaliza o carrinho do lojista aprovado em pedido B2B: transacional, com preco/estoque revalidados no servidor, snapshot imutavel dos itens e idempotente (repetir devolve o mesmo pedido).';

-- -----------------------------------------------------------------------------
-- 7) Fluxo de status do pedido B2B (distribuidora)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_set_order_status(
  p_quote_id uuid,
  p_status text,
  p_note text DEFAULT NULL
)
RETURNS TABLE (
  quote_id uuid,
  number integer,
  status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quote public.quotes%ROWTYPE;
  v_next text;
BEGIN
  SELECT q.* INTO v_quote
    FROM public.quotes q
   WHERE q.id = p_quote_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido nao encontrado.' USING ERRCODE = '22023';
  END IF;

  IF v_quote.origin IS DISTINCT FROM 'B2B' OR v_quote.buyer_customer_profile_id IS NULL THEN
    RAISE EXCEPTION 'Somente pedidos B2B confirmados usam o fluxo de status do portal B2B.'
      USING ERRCODE = '22023';
  END IF;

  -- Permissao do usuario na distribuidora (membro ativo + create_orders).
  IF NOT public.member_can(v_quote.company_id, 'create_orders') THEN
    RAISE EXCEPTION 'Sem permissao para alterar o status de pedidos desta empresa.'
      USING ERRCODE = '42501';
  END IF;

  p_status := upper(trim(p_status));

  IF p_status IS NULL OR p_status = '' THEN
    RAISE EXCEPTION 'Status invalido.' USING ERRCODE = '22023';
  END IF;

  IF p_status = v_quote.status THEN
    RETURN QUERY SELECT v_quote.id, v_quote.number, v_quote.status;
    RETURN;
  END IF;

  v_next := CASE v_quote.status
    WHEN 'SENT'           THEN 'RECEIVED'
    WHEN 'RECEIVED'       THEN 'IN_ANALYSIS'
    WHEN 'IN_ANALYSIS'    THEN 'APPROVED'
    WHEN 'APPROVED'       THEN 'SEPARATION'
    WHEN 'SEPARATION'     THEN 'INVOICED'
    WHEN 'INVOICED'       THEN 'OUT_FOR_DELIVERY'
    WHEN 'OUT_FOR_DELIVERY' THEN 'COMPLETED'
    ELSE NULL
  END;

  IF p_status = 'CANCELED' THEN
    IF v_quote.status IN ('COMPLETED', 'CANCELED') THEN
      RAISE EXCEPTION 'Pedido em status % nao pode ser cancelado.', v_quote.status
        USING ERRCODE = '22023';
    END IF;
  ELSIF p_status <> v_next THEN
    RAISE EXCEPTION 'Transicao invalida: % -> %.', v_quote.status, p_status
      USING ERRCODE = '22023';
  END IF;

  -- O historico (com o responsavel) e gravado pela trigger de status.
  UPDATE public.quotes
     SET status = p_status,
         updated_at = now()
   WHERE id = v_quote.id;

  RETURN QUERY SELECT v_quote.id, v_quote.number, p_status;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_set_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_set_order_status(uuid, text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_set_order_status(uuid, text, text) IS
  'Move o pedido B2B no fluxo comercial (recebido -> ... -> concluido/cancelado). Exige membro ativo da distribuidora com permissao create_orders; o responsavel e registrado no historico.';

-- -----------------------------------------------------------------------------
-- 8) Portal do lojista ("Meus Pedidos")
-- -----------------------------------------------------------------------------
-- Os pedidos do lojista sao lidos por RPC (SECURITY DEFINER) porque o
-- lojista precisa consultar o historico de compras mesmo quando o vinculo
-- comercial atual nao esta mais aprovado. O filtro e SEMPRE pelo perfil
-- global do autenticado: nenhum pedido de outro lojista e visivel.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.b2b_my_orders(
  p_company_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  number integer,
  company_id uuid,
  distributor_name text,
  distributor_slug text,
  status text,
  total numeric,
  item_count integer,
  quantity_total numeric,
  created_at timestamptz,
  expected_delivery date,
  installments integer,
  interval_days integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT q.id,
         q.number,
         q.company_id,
         c.name,
         c.slug,
         q.status,
         q.total,
         (SELECT count(*)::int FROM public.quote_items qi WHERE qi.quote_id = q.id),
         (SELECT COALESCE(sum(qi.quantity), 0) FROM public.quote_items qi WHERE qi.quote_id = q.id),
         q.created_at,
         q.expected_delivery,
         q.installments,
         q.interval_days
    FROM public.quotes q
    JOIN public.companies c ON c.id = q.company_id
   WHERE q.buyer_customer_profile_id = v_profile
     AND q.origin = 'B2B'
     AND q.deleted_at IS NULL
     AND (p_company_id IS NULL OR q.company_id = p_company_id)
     AND (
          p_status IS NULL
          OR btrim(p_status) = ''
          OR upper(btrim(p_status)) = 'ALL'
          OR q.status = upper(btrim(p_status))
        )
     AND (p_from IS NULL OR q.created_at >= p_from::timestamptz)
     AND (p_to IS NULL OR q.created_at < (p_to::timestamptz + interval '1 day'))
     AND (
          p_search IS NULL
          OR btrim(p_search) = ''
          OR q.number::text ILIKE '%' || btrim(p_search) || '%'
        )
   ORDER BY q.created_at DESC, q.number DESC
   LIMIT least(greatest(COALESCE(p_limit, 20), 1), 100)
   OFFSET greatest(COALESCE(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_orders(uuid, text, date, date, text, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_orders(uuid, text, date, date, text, integer, integer)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_orders(uuid, text, date, date, text, integer, integer) IS
  'Pedidos do lojista autenticado em todas as suas distribuidoras, com filtros (distribuidora, status, periodo, numero) e paginação no banco.';

-- 8.1) Distribuidoras com pedidos do lojista (filtro por distribuidora).
CREATE OR REPLACE FUNCTION public.b2b_my_distributors()
RETURNS TABLE (
  company_id uuid,
  name text,
  slug text,
  order_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT q.company_id,
         c.name,
         c.slug,
         count(*)::int
    FROM public.quotes q
    JOIN public.companies c ON c.id = q.company_id
   WHERE q.buyer_customer_profile_id = v_profile
     AND q.origin = 'B2B'
     AND q.deleted_at IS NULL
   GROUP BY q.company_id, c.name, c.slug
   ORDER BY c.name;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_distributors() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_distributors() TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_distributors() IS
  'Distribuidoras com pedidos do lojista autenticado (usado no filtro do portal Meus Pedidos).';

-- 8.2) Detalhe do pedido (itens + historico) para o lojista.
CREATE OR REPLACE FUNCTION public.b2b_my_order_detail(p_quote_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile uuid;
  v_result  jsonb;
BEGIN
  v_profile := public.b2b_current_customer_profile();
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'Perfil de lojista nao encontrado.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
           'id', q.id,
           'number', q.number,
           'company_id', q.company_id,
           'distributor_name', c.name,
           'distributor_slug', c.slug,
           'status', q.status,
           'total', q.total,
           'discount', q.discount,
           'created_at', q.created_at,
           'confirmed_at', q.b2b_confirmed_at,
           'expected_delivery', q.expected_delivery,
           'installments', q.installments,
           'interval_days', q.interval_days,
           'notes', q.notes,
           'commercial_terms', q.commercial_terms,
           'items', (
             SELECT COALESCE(jsonb_agg(
                      jsonb_build_object(
                        'product_id', qi.product_id,
                        'name', qi.product_name,
                        'sku', qi.product_sku,
                        'quantity', qi.quantity,
                        'price', qi.price,
                        'base_price', qi.base_price,
                        'discount', qi.discount,
                        'subtotal', qi.subtotal
                      )
                      ORDER BY qi.id
                    ), '[]'::jsonb)
               FROM public.quote_items qi
              WHERE qi.quote_id = q.id
           ),
           'history', (
             SELECT COALESCE(jsonb_agg(
                      jsonb_build_object(
                        'from', h.previous_status,
                        'to', h.new_status,
                        'by', h.changed_by_name,
                        'by_id', h.changed_by,
                        'note', h.note,
                        'at', h.created_at
                      )
                      ORDER BY h.created_at
                    ), '[]'::jsonb)
               FROM public.quote_status_history h
              WHERE h.quote_id = q.id
           )
         )
    INTO v_result
    FROM public.quotes q
    JOIN public.companies c ON c.id = q.company_id
   WHERE q.id = p_quote_id
     AND q.buyer_customer_profile_id = v_profile
     AND q.origin = 'B2B';

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Pedido nao encontrado.' USING ERRCODE = '22023';
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.b2b_my_order_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.b2b_my_order_detail(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.b2b_my_order_detail(uuid) IS
  'Detalhe do pedido B2B do lojista autenticado: itens (snapshot), condições comerciais e histórico de status.';

-- -----------------------------------------------------------------------------
-- 9) Diagnóstico (apenas NOTICE)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count
    FROM pg_policies
   WHERE schemaname = 'public'
     AND tablename = 'quote_status_history';

  IF v_count = 0 THEN
    RAISE NOTICE '[b2b][E6] ATENCAO: quote_status_history sem politicas RLS.';
  ELSE
    RAISE NOTICE '[b2b][E6] quote_status_history possui % politica(s) RLS.', v_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quotes_status_check'
  ) THEN
    RAISE NOTICE '[b2b][E6] ATENCAO: quotes_status_check ausente.';
  ELSE
    RAISE NOTICE '[b2b][E6] dominio de status do pedido ampliado.';
  END IF;
END $$;
