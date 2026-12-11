-- Painel "Quem está inserindo imagens" (CRM-Dashboard de produtos).
--
-- Regra: só é contabilizado o envio que foi a PRIMEIRA imagem do produto.
-- Reenviar/trocar a imagem de um produto que JÁ tinha imagem não é inserção de
-- imagem e, portanto, não aparece no painel.
--
-- A RPC `public.company_image_uploads` (usada por `src/lib/image-uploaders-query.ts`)
-- passa a devolver somente esses envios:
--
--  1. Envios gravados pela aplicação (`uploadProductImage`) carregam a marca
--     `metadata->>'had_previous_image'`. Quando o valor é `false`, o produto
--     não tinha imagem antes do envio — logo, é a primeira imagem.
--  2. Envios antigos (sem a marca) usam o histórico do `audit_log`: vale
--     apenas o envio mais antigo de cada produto, pois qualquer envio
--     posterior do mesmo produto é troca de imagem.
--
-- Observações:
--  * Nenhuma tabela é criada, alterada ou removida; nenhum registro é apagado.
--  * O histórico de auditoria continua completo: a troca de imagem continua
--    registrada em `audit_log` (apenas não entra na contagem do painel).
--  * O índice é parcial (apenas `product.image.upload`) para não pesar no
--    `audit_log` completo.

CREATE INDEX IF NOT EXISTS audit_log_image_upload_entity_idx
  ON public.audit_log (company_id, entity_id, created_at, id)
  WHERE action = 'product.image.upload';

DROP FUNCTION IF EXISTS public.company_image_uploads(uuid, timestamptz, timestamptz);

CREATE FUNCTION public.company_image_uploads(_company uuid, _from timestamptz, _to timestamptz)
RETURNS TABLE(user_id uuid, user_name text, entity_id uuid, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT DISTINCT ON (a.entity_id)
    a.user_id,
    COALESCE(NULLIF(p.name, ''), NULLIF(a.user_name, ''), 'Usuário'),
    a.entity_id,
    a.created_at
  FROM public.audit_log a
  LEFT JOIN public.profiles p ON p.id = a.user_id
  WHERE public.is_member_of(_company)
    AND a.company_id = _company
    AND a.user_id IS NOT NULL
    AND a.action = 'product.image.upload'
    AND a.created_at >= _from
    AND a.created_at < _to
    AND CASE
          WHEN (a.metadata ? 'had_previous_image')
            THEN (a.metadata->>'had_previous_image')::boolean IS FALSE
          ELSE NOT EXISTS (
                 SELECT 1
                   FROM public.audit_log prev
                  WHERE prev.company_id = a.company_id
                    AND prev.action = 'product.image.upload'
                    AND prev.entity_id = a.entity_id
                    AND prev.user_id IS NOT NULL
                    AND (prev.created_at, prev.id) < (a.created_at, a.id)
               )
        END
  ORDER BY a.entity_id, a.created_at ASC, a.id ASC
$function$;

REVOKE ALL ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.company_image_uploads(uuid, timestamptz, timestamptz) TO authenticated;
