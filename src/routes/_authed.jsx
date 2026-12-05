import { useEffect } from "react";
import { createFileRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { AuthGateError, requireSignedIn } from "@/components/auth/AuthGate";
import AppShell from "@/components/shell/AppShell";
import { useAuth } from "@/lib/AuthContext";
import { useMemberProfile } from "@/lib/memberProfile";

export const Route = createFileRoute("/_authed")({
  ssr: false,
  beforeLoad: requireSignedIn,
  errorComponent: AuthGateError,
  component: AuthedLayout,
});

function AuthedLayout() {
  const { user } = useAuth();
  const { profile, loading } = useMemberProfile();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const onOnboarding = pathname === "/onboarding";

  // New members finish their profile once after signing up; nothing else opens until they do.
  useEffect(() => {
    if (loading || !user) return;
    const complete = !!profile?.onboarding_complete;
    if (!complete && !onOnboarding) navigate({ to: "/onboarding", replace: true });
    else if (complete && onOnboarding) navigate({ to: "/home", replace: true });
  }, [loading, profile, onOnboarding, navigate, user]);

  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}