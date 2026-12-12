REVOKE ALL ON FUNCTION public.loja_listar_lojistas(uuid, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.loja_decidir_lojista(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.loja_listar_lojistas(uuid, text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_decidir_lojista(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_pode_gerenciar_lojistas(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.loja_solicitar_vinculo(uuid, text, text, text) TO authenticated, service_role;
