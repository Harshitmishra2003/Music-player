import { Route, Routes } from "react-router-dom";
import { ToastProvider } from "@/shared/Toast";
import { LibraryProvider } from "@/features/library";
import { PlayerProvider } from "@/features/player";
import { ListeningProvider } from "@/features/history";
import Shell from "@/layout/Shell";
import { AccountView, HomeView, LibraryView, PlaylistView, RecommendedPlaylistView, SearchView } from "@/features/music";
import { Login, Signup } from "@/features/auth";
import { About, Help } from "@/features/info";
import { LanguageScreen, PreferencesProvider, RequireOnboarding, SingersScreen } from "@/features/preferences";

export default function App() {
  return (
    <ToastProvider>
      <LibraryProvider>
        <PreferencesProvider>
          <ListeningProvider>
            <PlayerProvider>
              <Shell>
                <Routes>
                  <Route path="/onboarding/language" element={<RequireOnboarding><LanguageScreen /></RequireOnboarding>} />
                  <Route path="/onboarding/singers" element={<RequireOnboarding><SingersScreen /></RequireOnboarding>} />
                  <Route path="/" element={<RequireOnboarding><HomeView /></RequireOnboarding>} />
                  <Route path="/search" element={<RequireOnboarding><SearchView /></RequireOnboarding>} />
                  <Route path="/library" element={<RequireOnboarding><LibraryView /></RequireOnboarding>} />
                  <Route path="/playlist/:id" element={<RequireOnboarding><PlaylistView /></RequireOnboarding>} />
                  <Route path="/recommended-playlist" element={<RequireOnboarding><RecommendedPlaylistView /></RequireOnboarding>} />
                  <Route path="/account" element={<RequireOnboarding><AccountView /></RequireOnboarding>} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/signup" element={<Signup />} />
                  <Route path="/about" element={<RequireOnboarding><About /></RequireOnboarding>} />
                  <Route path="/about.html" element={<RequireOnboarding><About /></RequireOnboarding>} />
                  <Route path="/help" element={<RequireOnboarding><Help /></RequireOnboarding>} />
                  <Route path="/help.html" element={<RequireOnboarding><Help /></RequireOnboarding>} />
                </Routes>
              </Shell>
            </PlayerProvider>
          </ListeningProvider>
        </PreferencesProvider>
      </LibraryProvider>
    </ToastProvider>
  );
}
