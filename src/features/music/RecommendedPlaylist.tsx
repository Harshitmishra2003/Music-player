import { useState } from "react";
import { Link } from "react-router-dom";
import { useLibrary } from "@/features/library";
import { usePlayer } from "@/features/player";
import { PlusIcon, PlayIcon } from "@/shared/icons";
import type { Recommendation } from "./recommendation";
import { Art } from "./parts";

export function SaveRecommendation({ name, songs }: Pick<Recommendation, "name" | "songs">) {
  const { savePlaylist } = useLibrary();
  const [saving, setSaving] = useState(false);
  return (
    <button className="icon-btn round" aria-label={`Add ${name} to your playlists`}
      title={saving ? "Saving..." : "Add to your playlists"} disabled={saving} onClick={async () => {
        setSaving(true);
        try { await savePlaylist(name, songs); } finally { setSaving(false); }
      }}><PlusIcon /></button>
  );
}

export function RecommendedPlaylist({ name, songs, id, reason }: Recommendation) {
  const { playQueue } = usePlayer();
  const recommendation = { name, songs, id };
  return (
    <div className="recommended-playlist">
      <Link className="home-pick" to="/recommended-playlist" state={recommendation}>
        <Art song={songs[0]} /><span className="txt"><b>{name}</b>
          {reason ? <><span>{reason}</span><span>{songs.length} songs</span></> : <span>{songs.length} songs</span>}
        </span>
      </Link>
      <div className="recommendation-actions">
        <button className="play-btn sm" aria-label={`Play ${name}`} onClick={() => playQueue(songs, 0, { id, name })}><PlayIcon /></button>
        <SaveRecommendation {...recommendation} />
      </div>
    </div>
  );
}
