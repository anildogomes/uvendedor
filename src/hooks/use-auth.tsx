import React, { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  /** Conta suspensa pelo administrador do SaaS (sem acesso ao app). */
  suspended?: boolean;
}

export interface Membership {
  id: string;
  user_id: string;
  company_id: string;
  role: MembershipRole;
  is_manager: boolean;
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

function errorMessage(error: unknown): string {
  if (!error) return "";
  if (error instanceof Error) return error.message;
  // O cliente do Supabase devolve `PostgrestError` (um objeto simples, não
  // uma `Error`): sem ler o campo `message`, a detecção de falha
  // temporária não encontrava o padrão e o usuário recebia a mensagem
  // errada ("Atualize a página") em vez da de indisponibilidade temporária.
  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return String(error);
}

function isTemporarySupabaseError(error: unknown) {
  const message = errorMessage(error);
  return /503|service unavailable|temporar|failed to fetch|network|timeout|ECONNRESET|ECONNREFUSED/i.test(message);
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
  const [authError, setAuthError] = useState<string | null>(null);

  const loadedUserIdRef = useRef<string | null>(null);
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
    if (!mountedRef.current || generation !== authGenerationRef.current) return false;

    const [profileResult, membershipsResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, name, email, role, company_id, avatar_url, suspended")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("memberships")
        .select("id, user_id, company_id, role, is_manager, status, company:companies(id, name, slug, access_blocked)")
        .eq("user_id", userId)
        .eq("status", "ACTIVE"),
    ]);

    if (!mountedRef.current || generation !== authGenerationRef.current) return false;

    if (profileResult.error) console.error("[AuthProvider] Erro ao carregar perfil:", profileResult.error);
    if (membershipsResult.error) console.error("[AuthProvider] Erro ao carregar empresas:", membershipsResult.error);

    if (profileResult.error || membershipsResult.error) {
      const temporary = isTemporarySupabaseError(profileResult.error) || isTemporarySupabaseError(membershipsResult.error);
      setProfile(null);
      setMemberships([]);
      setCurrentCompanyId(null);
      clearCurrentCompany();
      setAuthError(temporary
        ? "O serviço de dados está temporariamente indisponível. Aguarde alguns segundos e tente novamente."
        : "Não foi possível carregar seus dados. Atualize a página para tentar novamente.");
      return false;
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

    return true;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    initializedRef.current = false;

    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mountedRef.current) return;

      setSession(nextSession);

      if (event === "TOKEN_REFRESHED") return;

      if (!nextSession?.user) {
        loadedUserIdRef.current = null;
        resetAuthState();
        setLoading(false);
        initializedRef.current = true;
        return;
      }

      const userId = nextSession.user.id;
      const isSameUser = loadedUserIdRef.current === userId;
      const shouldRefreshProfile = event === "SIGNED_IN" || event === "USER_UPDATED" || !isSameUser;

      if (!isSameUser) setLoading(true);

      if (!shouldRefreshProfile) return;

      const generation = ++authGenerationRef.current;
      void loadAll(userId, generation).finally(() => {
        if (!mountedRef.current || generation !== authGenerationRef.current) return;
        loadedUserIdRef.current = userId;
        setLoading(false);
      });
    });

    const restoreSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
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

        const userId = data.session.user.id;
        const generation = ++authGenerationRef.current;
        await loadAll(userId, generation);

        if (!mountedRef.current || generation !== authGenerationRef.current) return;
        loadedUserIdRef.current = userId;
        setLoading(false);
      } catch (restoreError) {
        console.error("[AuthProvider] Falha inesperada ao recuperar a sessão:", restoreError);
        if (!mountedRef.current) return;
        initializedRef.current = true;
        resetAuthState();
        setAuthError(isTemporarySupabaseError(restoreError)
          ? "O serviço de autenticação está temporariamente indisponível. Aguarde alguns segundos e tente novamente."
          : "Não foi possível recuperar sua sessão. Entre novamente.");
        setLoading(false);
      }
    };

    void restoreSession();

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

    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        console.error("[AuthProvider] Erro ao encerrar sessão:", error);
        setAuthError("Não foi possível encerrar a sessão. Tente novamente.");
      }
    } catch (signOutError) {
      console.error("[AuthProvider] Erro inesperado ao encerrar sessão:", signOutError);
      setAuthError("Não foi possível encerrar a sessão. Tente novamente.");
    }
  }, [resetAuthState]);

  const refresh = useCallback(async () => {
    if (!session?.user) return;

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

  // Evita recriar o objeto do contexto (e re-renderizar todos os consumidores)
  // quando o AuthProvider re-renderiza sem mudança real de estado.
  const authValue = useMemo<AuthContextValue>(
    () => ({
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
    }),
    [
      session,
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
    ],
  );

  return (
    <AuthContext.Provider value={authValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return context;
}
