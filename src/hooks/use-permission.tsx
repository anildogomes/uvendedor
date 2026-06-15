import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";

export const PERMISSIONS = {
  ADD_PRODUCT_IMAGES: "add_product_images",
  MANAGE_SKU_CONVERSIONS: "manage_sku_conversions",
  EDIT_PRODUCTS: "edit_products",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  [PERMISSIONS.ADD_PRODUCT_IMAGES]: "Adicionar imagens nos produtos",
  [PERMISSIONS.MANAGE_SKU_CONVERSIONS]: "Gerenciar conversões de SKU",
  [PERMISSIONS.EDIT_PRODUCTS]: "Editar dados de produtos (nome, SKU, preço, estoque)",
};

export function usePermission(key: PermissionKey): { allowed: boolean; loading: boolean } {
  const { currentMembership, isOwner } = useAuth();
  const [allowed, setAllowed] = useState(isOwner);
  const [loading, setLoading] = useState(!isOwner);

  useEffect(() => {
    if (isOwner) {
      setAllowed(true);
      setLoading(false);
      return;
    }
    if (!currentMembership) return;
    let mounted = true;
    setLoading(true);
    supabase
      .from("member_permissions")
      .select("allowed")
      .eq("membership_id", currentMembership.id)
      .eq("permission_key", key)
      .maybeSingle()
      .then(({ data }) => {
        if (!mounted) return;
        setAllowed(Boolean(data?.allowed));
        setLoading(false);
      });
    return () => { mounted = false; };
  }, [currentMembership, isOwner, key]);

  return { allowed, loading };
}
