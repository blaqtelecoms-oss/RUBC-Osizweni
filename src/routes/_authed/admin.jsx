import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import EmptyState from "@/components/shell/EmptyState";
import { useAuth } from "@/lib/AuthContext";

export const Route = createFileRoute("/_authed/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const { user, isLoadingAuth } = useAuth();

  if (isLoadingAuth) {
    return <div className="glass h-[220px] animate-pulse" aria-label="Checking access" />;
  }

  if (user?.role !== "admin") {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="The church office is for admins"
        hint="Your account is a member account. Ask a church admin if you need access to members, library, media, events or finance."
        action={
          <Link to="/home" className="pill-btn mt-2 no-underline">
            Back to members home
          </Link>
        }
      />
    );
  }

  return <Outlet />;
}