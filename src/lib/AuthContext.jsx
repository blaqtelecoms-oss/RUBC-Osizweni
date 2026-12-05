import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo } from "react";
import { supabase } from "@/lib/supabase";
import { toAppUser } from "@/lib/supabase-user";
import { currentUrl } from "@/lib/authReturnTo";

/**
 * The visitor, resolved once per page load and cached in the router's QueryClient:
 * the login gate (src/components/auth/AuthGate.jsx) reads it with
 * `context.queryClient.ensureQueryData(authQuery)`, components with `useAuth()`.
 * Resolves to `{ user, error }`; an anonymous visitor is `{ user: null, error: null }`.
 */
export const authQuery = queryOptions({
  queryKey: ["auth", "me"],
  queryFn: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!data.session) return { user: null, error: null };

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", data.session.user.id)
      .maybeSingle();
    if (profileError) throw profileError;

    return { user: toAppUser(data.session.user, profile), error: null };
  },
  staleTime: Infinity,
  retry: false,
});

const AuthContext = createContext(null);

/**
 * Client-side session state. The server renders every page anonymously and the
 * query only runs in the browser after hydration, so the first client render
 * matches the server markup. Gate user-specific UI on `isLoadingAuth`.
 */
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const { data, error, isPending } = useQuery(authQuery);

  // Sign-in, sign-out and token refresh all re-read the visitor.
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      queryClient.invalidateQueries({ queryKey: authQuery.queryKey });
    });
    return () => listener.subscription.unsubscribe();
  }, [queryClient]);

  const value = useMemo(
    () => ({
      user: data?.user ?? null,
      isAuthenticated: !!data?.user,
      isLoadingAuth: isPending,
      authError: data?.error ?? (error ? { type: "unknown", message: error.message ?? "Failed to load session" } : null),
      refresh: () => queryClient.fetchQuery({ ...authQuery, staleTime: 0 }),
      logout: async (redirectTo = "/login") => {
        queryClient.setQueryData(authQuery.queryKey, { user: null, error: null });
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        const target = new URL(redirectTo, window.location.origin);
        window.location.href = target.origin === window.location.origin ? target.href : `${window.location.origin}/login`;
      },
      // Full-page sign-in: /login with the current page as the way back.
      navigateToLogin: () => {
        const url = new URL("/login", window.location.origin);
        url.searchParams.set("returnTo", currentUrl());
        window.location.href = url.href;
      },
    }),
    [data, error, isPending, queryClient],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
