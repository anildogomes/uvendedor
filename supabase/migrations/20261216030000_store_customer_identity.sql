-- Identidade do cliente logado na loja virtual privada.
-- Retorna o nome/razão social do cliente autenticado para a distribuidora,
-- sem expor dados de outra distribuidora.
--
-- Escopo:
--   - vínculo (distributor_customers) da MESMA distribuidora (p_company_id);
--   - status aprovado;
--   - nome vem do cadastro comercial (customers) ou do próprio vínculo.

CREATE OR REPLACE FUNCTION public.store_customer_identity(p_company_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_nome text;
  v_email text;
  v_documento text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('authenticated', false);
  END IF;

  SELECT
    COALESCE(NULLIF(c.name, ''), NULLIF(dc.customer_name, ''), NULLIF(dc.razao_social, ''), NULLIF(dc.nome, ''), u.email) AS nome,
    COALESCE(dc.customer_email, dc.email, dc.usuario_email, u.email) AS email,
    COALESCE(dc.customer_document, dc.cnpj, dc.cpf, dc.documento) AS documento
  INTO v_nome, v_email, v_documento
  FROM public.distributor_customers dc
  LEFT JOIN public.customers c ON c.id = dc.linked_customer_id AND c.company_id = p_company_id
  LEFT JOIN auth.users u ON u.id = dc.customer_id
  WHERE dc.company_id = p_company_id
    AND dc.customer_id = v_user_id
    AND dc.status = 'aprovado'
  LIMIT 1;

  IF v_nome IS NULL THEN
    RETURN jsonb_build_object('authenticated', true, 'nome', NULL, 'email', NULL);
  END IF;

  RETURN jsonb_build_object(
    'authenticated', true,
    'nome', v_nome,
    'email', v_email,
    'documento', v_documento
  );
END;
$$;

REVOKE ALL ON FUNCTION public.store_customer_identity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.store_customer_identity(uuid) TO authenticated, service_role;

-- Garante que o lojista aprovado na aba "Lojistas" do CRM aponte para o
-- cadastro comercial JÁ existente na distribuidora (public.customers),
-- sem criar um cliente duplicado. O preenchimento acontece pelo app
-- (src/lib/lojistas-clientes.functions.ts) a partir do documento gravado
-- no pedido de acesso; aqui apenas deixamos o vínculo íntegro e único.
CREATE UNIQUE INDEX IF NOT EXISTS uq_distributor_customers_company_document
  ON public.distributor_customers (company_id, regexp_replace(COALESCE(customer_document, cnpj, cpf, documento, ''), '\D', '', 'g'))
  WHERE regexp_replace(COALESCE(customer_document, cnpj, cpf, documento, ''), '\D', '', 'g') <> '';
