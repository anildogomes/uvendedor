-- Adiciona função SECURITY DEFINER para ler audit_log a partir do browser.
-- O trigger já popula a tabela (server-side); falta só a leitura.
-- Esta função busca o company_id do usuário pelas memberships e
-- retorna apenas os logs da empresa dele — sem DROP nem alteração de policies existentes.

-- Função de leitura que ignora RLS (roda como owner do banco)
CREATE OR REPLACE FUNCTION read_audit_log(p_limit integer DEFAULT 20, p_offset integer DEFAULT 0)
RETURNS TABLE(
    id uuid,
    user_name text,
    action text,
    entity_type text,
    entity_id uuid,
    entity_name text,
    metadata jsonb,
    created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id uuid;
    v_company_id uuid;
BEGIN
    -- Obtém o usuário autenticado
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RETURN;
    END IF;

    -- Busca o company_id ativo do usuário
    SELECT m.company_id INTO v_company_id
    FROM memberships m
    WHERE m.user_id = v_user_id
      AND m.status = 'ACTIVE'
    LIMIT 1;

    IF v_company_id IS NULL THEN
        RETURN;
    END IF;

    -- Retorna os logs da empresa com paginação
    RETURN QUERY
    SELECT a.id, a.user_name, a.action, a.entity_type, a.entity_id, a.entity_name, a.metadata, a.created_at
    FROM audit_log a
    WHERE a.company_id = v_company_id
    ORDER BY a.created_at DESC
    LIMIT p_limit
    OFFSET p_offset;
END;
$$;

-- Função de contagem para paginação (mesmo padrão)
CREATE OR REPLACE FUNCTION count_audit_log()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user_id uuid;
    v_company_id uuid;
    v_count integer;
BEGIN
    v_user_id := auth.uid();
    IF v_user_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT m.company_id INTO v_company_id
    FROM memberships m
    WHERE m.user_id = v_user_id
      AND m.status = 'ACTIVE'
    LIMIT 1;

    IF v_company_id IS NULL THEN
        RETURN 0;
    END IF;

    SELECT count(*) INTO v_count
    FROM audit_log a
    WHERE a.company_id = v_company_id;

    RETURN v_count;
END;
$$;
