import type { DailyPlaylist } from "@/features/history";
import { RecommendedPlaylist } from "./RecommendedPlaylist";
import { ScrollRail } from "./ScrollRail";

function SectionSkeleton() {
  return (
    <div className="skeletons" aria-label="Loading">
      {Array.from({ length: 6 }, (_, index) => <div key={index} className="skeleton" />)}
    </div>
  );
}

interface SectionStatus {
  loading: boolean;
}

export function TopPicksSection({ playlists, loading }: SectionStatus & {
  playlists: DailyPlaylist[];
}) {
  return (
    <section className="home-section">
      <div className="home-section-head"><div><p className="eyebrow">TOP PICKS</p><h2>Top picks</h2>
      </div></div>
      {loading ? <SectionSkeleton /> : playlists.length ? (
        <ScrollRail className="recommendations-rail" label="Recent top picks">
          {playlists.map((playlist) => (
            <RecommendedPlaylist key={playlist.name} name={playlist.name} songs={playlist.songs}
              reason="A separate set of picks selected for that day."
              id={`top-picks:${playlist.name}`} />
          ))}
        </ScrollRail>
      ) : <p className="empty">Not enough distinct songs are available for top picks yet.</p>}
    </section>
  );
}

export function DailyMixesSection({ playlists, loading, activityUnavailable }: SectionStatus & {
  playlists: DailyPlaylist[];
  activityUnavailable: boolean;
}) {
  return (
    <section className="home-section">
      <div className="home-section-head">
        <div><p className="eyebrow">YOUR DAILY MIXES</p><h2>Daily mixes</h2>
        </div>
      </div>
      {loading ? <SectionSkeleton /> : playlists.length ? (
        <ScrollRail className="recommendations-rail" label="Recent daily playlists">
          {playlists.map((playlist) => (
            <RecommendedPlaylist key={playlist.name} name={playlist.name} songs={playlist.songs}
              reason="Built from that day's favourite singers, searches, listening and discoveries."
              id={`daily:${playlist.name}`} />
          ))}
        </ScrollRail>
      ) : <p className="empty">{activityUnavailable
        ? "Your activity is unavailable. Try again above."
        : "Not enough distinct songs under 10 minutes are available for a daily playlist yet."}</p>}
    </section>
  );
}

export function WeeklyPlaylistsSection({ playlists, loading, signInRequired = false }: SectionStatus & {
  playlists: DailyPlaylist[];
  signInRequired?: boolean;
}) {
  return (
    <section className="home-section">
      <div className="home-section-head"><div><p className="eyebrow">RECENT WEEKS</p><h2>Weekly playlists</h2>
      </div></div>
      {loading ? <SectionSkeleton /> : playlists.length ? (
        <ScrollRail className="recommendations-rail" label="Weekly playlists">
          {playlists.map((playlist) => (
            <RecommendedPlaylist key={playlist.name} name={playlist.name} songs={playlist.songs}
              reason="Combines listening, favourite singers and discoveries for the week."
              id={`weekly:${playlist.name}`} />
          ))}
        </ScrollRail>
      ) : <p className="empty">{signInRequired
        ? "Sign in to save your weekly playlist."
        : "Not enough distinct songs are available to build a weekly playlist yet."}</p>}
    </section>
  );
}
