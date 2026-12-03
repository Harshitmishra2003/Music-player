import { Link } from "react-router-dom";

export function About() {
  return (
    <div className="auth-card">
      <h2>About Music Player</h2>
      <p>
        Music Player is a calm, audio-only music player. Search for songs, save your
        favourites and playlists to your account, or play files from your own device.
      </p>
      <Link to="/">Back to the player</Link>
    </div>
  );
}

export function Help() {
  return (
    <div className="auth-card">
      <h2>Help</h2>
      <p>
        Use Search to find a song and tap it to play. Tap the heart to save it to Liked songs, or “···” to add it to a
        playlist. Log in to keep your library across devices.
      </p>
      <p>Found a problem? Email hm455416@gmail.com</p>
      <Link to="/">Back to the player</Link>
    </div>
  );
}
