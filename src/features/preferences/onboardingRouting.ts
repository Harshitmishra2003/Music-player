export function shouldRedirectToOnboarding(input: {
  hasUser: boolean;
  loaded: boolean;
  synced: boolean;
  error: string;
  onboardingDone: boolean;
  pathname: string;
}): boolean {
  return input.hasUser && input.loaded && input.synced && !input.error &&
    !input.onboardingDone && !input.pathname.startsWith("/onboarding/");
}
