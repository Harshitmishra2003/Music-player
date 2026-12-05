import { Link } from "react-router-dom";
import { HeadphonesIcon, HeartIcon, LibraryIcon, MusicIcon, SearchIcon, UploadIcon } from "@/shared/icons";

export function About() {
  return (
    <div className="view info-view">
      <header className="info-hero">
        <div className="info-hero-copy">
          <p className="eyebrow">YOUR DAILY ESCAPE</p>
          <h1>A little space for your music.</h1>
          <p>Discover something new, revisit your favourites, and make every day sound a little more like you.</p>
          <Link className="pill" to="/">Explore the player</Link>
        </div>
        <div className="info-record" aria-hidden="true"><div><HeadphonesIcon /></div></div>
      </header>

      <section aria-labelledby="about-features">
        <p className="eyebrow">MADE FOR LISTENING</p>
        <h2 id="about-features">Your music, your way</h2>
        <div className="info-grid">
          <article className="info-card"><SearchIcon /><h3>Find your next favourite</h3><p>Search for songs and artists, or explore trending music.</p></article>
          <article className="info-card"><HeartIcon /><h3>Keep what you love</h3><p>Save liked songs and create playlists with your account.</p></article>
          <article className="info-card"><MusicIcon /><h3>Made for you</h3><p>Get a daily mix inspired by your listening, likes, playlists and searches.</p></article>
          <article className="info-card"><UploadIcon /><h3>Bring your own music</h3><p>Play audio files from your device alongside your discoveries.</p></article>
        </div>
      </section>
      <div className="info-footer"><span>Need a hand?</span><Link to="/help">Visit Help</Link></div>
    </div>
  );
}

export function Help() {
  return (
    <div className="view info-view">
      <header className="info-page-head">
        <p className="eyebrow">WE'RE HERE TO HELP</p>
        <h1>How can we help?</h1>
        <p>Everything you need to get back to the music.</p>
      </header>
      <section aria-labelledby="help-guide">
        <h2 id="help-guide">Getting started</h2>
        <div className="info-grid">
          <article className="info-card"><SearchIcon /><h3>Search and play</h3><p>Search for a song or artist and select a track to play it. Use the player controls to pause, skip or adjust the volume.</p></article>
          <article className="info-card"><LibraryIcon /><h3>Save your music</h3><p>Sign in, tap the heart to like a song, or use its menu to add it to a playlist.</p></article>
          <article className="info-card"><HeadphonesIcon /><h3>Explore your mix</h3><p>Your daily mix uses your listening, likes, playlists and submitted searches. A saved mix refreshes the next day.</p></article>
          <article className="info-card"><UploadIcon /><h3>Play local files</h3><p>Choose “Add from device” on Home. Local files stay in the current browser session and must be added again after a refresh.</p></article>
        </div>
      </section>
      <section className="info-contact" aria-labelledby="contact-heading">
        <div><p className="eyebrow">DEVELOPER &amp; ADMINISTRATOR</p><h2 id="contact-heading">Need more help?</h2>
          <p>Contact Harshit Mishra for support, feedback or to report an issue. Include what happened and any error message.</p></div>
        <a className="pill" href="mailto:hm4554126@gmail.com">hm4554126@gmail.com</a>
      </section>
      <div className="info-footer"><Link to="/">Back to the player</Link><Link to="/about">About Music Player</Link></div>
    </div>
  );
}
