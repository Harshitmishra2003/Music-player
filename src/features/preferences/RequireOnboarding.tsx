import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { usePreferences } from "./PreferencesContext";
import { shouldRedirectToOnboarding } from "./onboardingRouting";

export function RequireOnboarding({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { loaded, synced, error, preferences } = usePreferences();
  const location = useLocation();
  if (shouldRedirectToOnboarding({
    hasUser: !!user, loaded, synced, error, onboardingDone: preferences.onboardingDone, pathname: location.pathname,
  })) {
    return <Navigate to="/onboarding/language" replace />;
  }
  return <>{children}</>;
}
