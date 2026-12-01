import React, { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "owner" | "seller";
export type MembershipRole = "OWNER" | "SELLER";
export type MembershipStatus = "ACTIVE" | "INVITED";

export interface AppProfile {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  company_id: string | null;
  avatar_url: string | null;
}

export interface Membership {
  id: string;
  user_id: string;
  company_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  company: { id: string; name: string; slug: string; access_blocked?: boolean } | null;
}

const CURRENT_COMPANY_KEY = "uvendedor.currentCompanyId";

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: AppProfile | null;
  memberships: Membership[];
  currentCompanyId: string | null;
  currentMembership: Membership | null;
  isOwner: boolean;
  loading: boolean;
  authError: string | null;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  switchCompany: (companyId: string) => void;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

function clearCurrentCompany() {
  if (typeof window !== "undefined") window.localStorage.removeItem(CURRENT_COMPANY_KEY);
}

function isTemporarySupabaseError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /503|service unavailable|temporar|failed to fetch|network|timeout/i.test(message);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [currentCompanyId, setCurrentCompanyId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(CURRENT_COMPANY_KEY);
  });
  const [loading, setLoading] = useState(true);
  const loadedUserIdRef = useRef<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const authGenerationRef = useRef(0);
  const initializedRef = useRef(false);
  const mountedRef = useRef(true);

  const resetAuthState = useCallback(() => {
    authGenerationRef.current += 1;
    setProfile(null);
    setMemberships([]);
    setCurrentCompanyId(null);
    clearCurrentCompany();
    setAuthError(null);
  }, []);

  const loadAll = useCallback(async (userId: string, generation: number) => {
    if (!mountedRef.current || generation !== authGenerationRef.current) return;

    const [profileResult, membershipsResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, name, email, role, company_id, avatar_url")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("memberships")
        .select("id, user_id, company_id, role, status, company:companies(id, name, slug, access_blocked)")
        .eq("user_id", userId)
        .eq("status", "ACTIVE"),
    ]);

    if (!mountedRef.current || generation !== authGenerationRef.current) return;

    if (profileResult.error) console.error("[AuthProvider] Erro ao carregar perfil:", profileResult.error);
    if (membershipsResult.error) console.error("[AuthProvider] Erro ao carregar empresas:", membershipsResult.error);

    if (profileResult.error || membershipsResult.error) {
      const temporary = isTemporarySupabaseError(profileResult.error) || isTemporarySupabaseError(membershipsResult.error);
      setProfile((profileResult.data as AppProfile | null) ?? null);
      setMemberships((membershipsResult.data as unknown as Membership[]) ?? []);
      setAuthError(temporary
        ? "O serviço de dados está temporariamente indisponível. Aguarde alguns segundos e tente novamente."
        : "Não foi possível carregar seus dados. Atualize a página para tentar novamente.");
      return;
    }

    const nextProfile = (profileResult.data as AppProfile | null) ?? null;
    const list = (membershipsResult.data as unknown as Membership[]) ?? [];
    setProfile(nextProfile);
    setMemberships(list);
    setAuthError(null);

    setCurrentCompanyId((previous) => {
      const valid = previous !== null && list.some((item) => item.company_id === previous);
      const next = valid ? previous : list.length === 1 ? list[0].company_id : null;
      if (typeof window !== "undefined") {
        if (next) window.localStorage.setItem(CURRENT_COMPANY_KEY, next);
        else window.localStorage.removeItem(CURRENT_COMPANY_KEY);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    initializedRef.current = false;

    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mountedRef.current) return;

      setSession(nextSession);
      if (event === "TOKEN_REFRESHED") return;

      if (nextSession?.user) {
        const generation = ++authGenerationRef.current;
        const userId = nextSession.user.id;
        // Só bloqueia a tela quando o usuário muda. Para o mesmo usuário (ex.: a aba voltou a ter foco)
        // os dados são atualizados em segundo plano, senão as páginas seriam desmontadas e perderiam
        // o que está aberto (janelas, buscas, formulários).
        if (loadedUserIdRef.current !== userId) setLoading(true);
        void loadAll(userId, generation).finally(() => {
          if (mountedRef.current && generation === authGenerationRef.current) {
            loadedUserIdRef.current = userId;
            setLoading(false);
          }
        });
      } else {
        loadedUserIdRef.current = null;
        resetAuthState();
        setLoading(false);
        initializedRef.current = true;
      }
    });

    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!mountedRef.current || initializedRef.current) return;
      initializedRef.current = true;

      if (error) {
        console.error("[AuthProvider] Erro ao recuperar sessão:", error);
        resetAuthState();
        setAuthError("Não foi possível recuperar sua sessão. Entre novamente.");
        setLoading(false);
        return;
      }

      setSession(data.session);
      if (!data.session?.user) {
        resetAuthState();
        setLoading(false);
        return;
      }

      const generation = ++authGenerationRef.current;
      const userId = data.session.user.id;
      await loadAll(userId, generation);
      if (mountedRef.current && generation === authGenerationRef.current) {
        loadedUserIdRef.current = userId;
        setLoading(false);
      }
    });

    return () => {
      mountedRef.current = false;
      authGenerationRef.current += 1;
      subscription.subscription.unsubscribe();
    };
  }, [loadAll, resetAuthState]);

  const signOut = useCallback(async () => {
    loadedUserIdRef.current = null;
    resetAuthState();
    setLoading(false);
    const { error } = await supabase.auth.signOut();
    if (error) console.error("[AuthProvider] Erro ao encerrar sessão:", error);
  }, [resetAuthState]);

  const refresh = useCallback(async () => {
    if (!session?.user) return;
    // Atualização em segundo plano: não liga o "Carregando..." global, que desmontaria a página
    // atual e fecharia qualquer janela aberta (ex.: detalhes do produto no Dashboard).
    const generation = ++authGenerationRef.current;
    await loadAll(session.user.id, generation);
    if (mountedRef.current && generation === authGenerationRef.current) setLoading(false);
  }, [loadAll, session]);

  const switchCompany = useCallback((companyId: string) => {
    if (!memberships.some((membership) => membership.company_id === companyId)) {
      console.warn("[AuthProvider] Tentativa de trocar para uma empresa sem vínculo ativo.");
      return;
    }

    setCurrentCompanyId(companyId);
    if (typeof window !== "undefined") window.localStorage.setItem(CURRENT_COMPANY_KEY, companyId);
  }, [memberships]);

  const currentMembership = memberships.find((membership) => membership.company_id === currentCompanyId) ?? null;
  const isOwner = currentMembership?.role === "OWNER";

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        memberships,
        currentCompanyId,
        currentMembership,
        isOwner,
        loading,
        authError,
        signOut,
        refresh,
        switchCompany,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return context;
}
