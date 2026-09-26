import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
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
  company: { id: string; name: string; slug: string } | null;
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
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  switchCompany: (companyId: string) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AppProfile | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [currentCompanyId, setCurrentCompanyId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(CURRENT_COMPANY_KEY);
  });
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async (userId: string) => {
    const [{ data: p }, { data: m }] = await Promise.all([
      supabase.from("profiles").select("id, name, email, role, company_id, avatar_url").eq("id", userId).maybeSingle(),
      supabase
        .from("memberships")
        .select("id, user_id, company_id, role, status, company:companies(id, name, slug)")
        .eq("user_id", userId)
        .eq("status", "ACTIVE"),
    ]);
    setProfile((p as AppProfile | null) ?? null);
    const list = (m as unknown as Membership[]) ?? [];
    setMemberships(list);

    setCurrentCompanyId((prev) => {
      const valid = prev && list.some((x) => x.company_id === prev);
      if (valid) return prev;
      const next = list.length === 1 ? list[0].company_id : null;
      if (typeof window !== "undefined") {
        if (next) window.localStorage.setItem(CURRENT_COMPANY_KEY, next);
        else window.localStorage.removeItem(CURRENT_COMPANY_KEY);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    let initialized = false;

    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return;
      setSession(newSession);

      if (event === "TOKEN_REFRESHED") return; // não recarrega dados em refresh silencioso

      if (newSession?.user) {
        loadAll(newSession.user.id).finally(() => {
          if (mounted) setLoading(false);
          initialized = true;
        });
      } else {
        setProfile(null);
        setMemberships([]);
        setCurrentCompanyId(null);
        if (typeof window !== "undefined") window.localStorage.removeItem(CURRENT_COMPANY_KEY);
        setLoading(false);
        initialized = true;
      }
    });

    // Fallback: caso INITIAL_SESSION não dispare em algum runtime
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted || initialized) return;
      setSession(data.session);
      if (data.session?.user) loadAll(data.session.user.id).finally(() => mounted && setLoading(false));
      else setLoading(false);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadAll]);

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const refresh = useCallback(async () => {
    if (session?.user) await loadAll(session.user.id);
  }, [session, loadAll]);

  const switchCompany = useCallback((companyId: string) => {
    setCurrentCompanyId(companyId);
    if (typeof window !== "undefined") window.localStorage.setItem(CURRENT_COMPANY_KEY, companyId);
  }, []);

  const currentMembership = memberships.find((m) => m.company_id === currentCompanyId) ?? null;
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
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
