import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";

export const PERMISSIONS = {
  ADD_PRODUCT_IMAGES: "add_product_images",
  VIEW_PRODUCT_IMAGES: "view_product_images",
  MANAGE_SKU_CONVERSIONS: "manage_sku_conversions",
  EDIT_PRODUCTS: "edit_products",
  HIDE_PRODUCTS: "hide_products",
  DELETE_INTERACTIONS: "delete_interactions",
  CUSTOMIZE_STOREFRONT: "customize_storefront",
  CREATE_PRODUCTS: "create_products",
  MANAGE_CRM: "manage_crm",
  MANAGE_ACCESS_REQUESTS: "manage_access_requests",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  [PERMISSIONS.ADD_PRODUCT_IMAGES]: "Adicionar imagens nos produtos",
  [PERMISSIONS.VIEW_PRODUCT_IMAGES]: "Mostrar imagens dos produtos",
  [PERMISSIONS.MANAGE_SKU_CONVERSIONS]: "Gerenciar conversões de SKU",
  [PERMISSIONS.EDIT_PRODUCTS]: "Editar dados de produtos (nome, SKU, preço, estoque)",
  [PERMISSIONS.HIDE_PRODUCTS]: "Ocultar produtos das buscas (CRM e loja virtual)",
  [PERMISSIONS.DELETE_INTERACTIONS]: "Excluir atendimentos",
  [PERMISSIONS.CUSTOMIZE_STOREFRONT]: "Acessar personalização da loja virtual",
  [PERMISSIONS.CREATE_PRODUCTS]: "Novo produto (cadastro manual e importar XLSX)",
  [PERMISSIONS.MANAGE_CRM]: "Gerenciar o CRM comercial (agenda de atendimentos)",
  [PERMISSIONS.MANAGE_ACCESS_REQUESTS]: "Gerenciar solicitações de acesso de lojistas",
};

export function usePermission(key: PermissionKey): {
  allowed: boolean;
  loading: boolean;
  ready: boolean;
  refetch: () => void;
} {
  const { currentMembership, isOwner, loading: authLoading } = useAuth();
  const [allowed, setAllowed] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  const refetch = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    // Still resolving auth/membership — keep loading, don't lock to false.
    if (authLoading) {
      setLoading(true);
      setReady(false);
      return;
    }
    if (isOwner) {
      setAllowed(true);
      setReady(true);
      setLoading(false);
      return;
    }
    if (!currentMembership) {
      setAllowed(false);
      setReady(true);
      setLoading(false);
      return;
    }
    let mounted = true;
    setLoading(true);
    setReady(false);
    const load = async () => {
      try {
        const { data, error } = await supabase
          .from("member_permissions")
          .select("allowed")
          .eq("membership_id", currentMembership.id)
          .eq("permission_key", key)
          .maybeSingle();
        if (!mounted) return;
        if (error) {
          // Falha ao consultar a permissão: nega o acesso (fail-closed) e libera a UI,
          // evitando que a tela fique em estado de carregamento permanente.
          console.error("[usePermission] Falha ao carregar a permissão:", error.message);
          setAllowed(false);
          setReady(true);
          setLoading(false);
          return;
        }
        setAllowed(Boolean(data?.allowed));
        setReady(true);
        setLoading(false);
      } catch (error) {
        if (!mounted) return;
        console.error("[usePermission] Erro inesperado ao carregar a permissão:", error);
        setAllowed(false);
        setReady(true);
        setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [currentMembership, isOwner, authLoading, key, tick]);

  return { allowed, loading, ready, refetch };
}
