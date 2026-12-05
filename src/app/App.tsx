import { Route, Routes } from "react-router-dom";
import { ToastProvider } from "@/shared/Toast";
import { LibraryProvider } from "@/features/library";
import { PlayerProvider } from "@/features/player";
import { ListeningProvider } from "@/features/history";
import Shell from "@/layout/Shell";
import { AccountView, HomeView, LibraryView, PlaylistView, RecommendedPlaylistView, SearchView } from "@/features/music";
import { Login, Signup } from "@/features/auth";
import { About, Help } from "@/features/info";

export default function App() {
  return (
    <ToastProvider>
      <LibraryProvider>
        <ListeningProvider>
          <PlayerProvider>
            <Shell>
              <Routes>
                <Route path="/" element={<HomeView />} />
                <Route path="/search" element={<SearchView />} />
                <Route path="/library" element={<LibraryView />} />
                <Route path="/playlist/:id" element={<PlaylistView />} />
                <Route path="/recommended-playlist" element={<RecommendedPlaylistView />} />
                <Route path="/account" element={<AccountView />} />
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/about" element={<About />} />
                <Route path="/about.html" element={<About />} />
                <Route path="/help" element={<Help />} />
                <Route path="/help.html" element={<Help />} />
              </Routes>
            </Shell>
          </PlayerProvider>
        </ListeningProvider>
      </LibraryProvider>
    </ToastProvider>
  );
}
