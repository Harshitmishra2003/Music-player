import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { usePreferences } from "./PreferencesContext";

export function RequireOnboarding({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { loaded, preferences } = usePreferences();
  const location = useLocation();
  if (!user || !loaded) return <>{children}</>;
  if (!preferences.onboardingDone && !location.pathname.startsWith("/onboarding/")) {
    return <Navigate to="/onboarding/language" replace />;
  }
  return <>{children}</>;
}
