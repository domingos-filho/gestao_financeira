import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";

export function LoadingScreen() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center text-muted">
      Abrindo o UniConta…
    </div>
  );
}

export function RequireAuth() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (user) return <Outlet />;
  if (loading) return <LoadingScreen />;
  return <Navigate to="/login" replace state={{ from: pathname }} />;
}
