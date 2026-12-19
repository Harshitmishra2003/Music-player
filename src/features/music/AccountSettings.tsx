import { collection, deleteDoc, doc, getDocs, writeBatch } from "firebase/firestore";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/features/auth";
import { clearActivityStats } from "@/features/history/stats";
import { useMixDay } from "@/features/history/mixDay";
import { usePreferences } from "@/features/preferences";
import { useListening } from "@/features/history";
import { db } from "@/services/firebase";
import { useToast } from "@/shared/Toast";
import { useMixes } from "./useMixes";

const REGIONS = [
  ["", "Automatic"], ["IN", "India"], ["US", "United States"], ["GB", "United Kingdom"],
  ["CA", "Canada"], ["AU", "Australia"], ["NZ", "New Zealand"], ["SG", "Singapore"],
  ["MY", "Malaysia"], ["ZA", "South Africa"],
];

export function AccountSettings() {
  const { user } = useAuth();
  const { preferences, savePreferences } = usePreferences();
  const { taste } = useListening();
  const toast = useToast();
  const today = useMixDay();
  const mixes = useMixes(today);
  const [busy, setBusy] = useState(false);
  const learnedArtists = Object.entries(taste.artists).sort((left, right) => right[1] - left[1])
    .map(([name]) => name).slice(0, 10);

  const clearTaste = async () => {
    if (!user || !window.confirm("Clear learned artists and listening taste?")) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, "users", user.uid, "recommendationData", "taste"));
      toast("Learned taste cleared.");
    } catch (error) {
      console.error("Could not clear taste:", error);
      toast("Couldn't clear learned taste.");
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = async () => {
    if (!user || !window.confirm("Clear your listening history and play/search counts?")) return;
    setBusy(true);
    try {
      const collections = await Promise.all([
        getDocs(collection(db, "users", user.uid, "listeningHistory")),
        getDocs(collection(db, "users", user.uid, "stats")),
      ]);
      const docs = collections.flatMap((snapshot) => snapshot.docs);
      if (docs.length > 500) throw new Error("Too many records to clear in one Firestore batch.");
      const batch = writeBatch(db);
      docs.forEach((item) => batch.delete(item.ref));
      if (docs.length) await batch.commit();
      clearActivityStats(user.uid);
      toast("Listening history cleared.");
    } catch (error) {
      console.error("Could not clear listening history:", error);
      toast("Couldn't clear listening history.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-accordion" aria-label="Personalization settings">
      <details open>
        <summary>Personalization</summary>
        <div className="settings-content">
          <Link className="settings-row" to="/onboarding/language?section=languages">
            <span><b>Languages</b><small>{preferences.languages.join(", ") || "Choose languages"}</small></span>
          </Link>
          <Link className="settings-row" to="/onboarding/singers?section=singers">
            <span><b>Favourite singers</b><small>{preferences.singers.length} / 5 singers</small></span>
          </Link>
          <label className="settings-row region-setting settings-feature-hidden">
            <span><b>Region</b><small>Used for local trending music</small></span>
            <select aria-label="Trending music region" value={preferences.region ?? ""}
              onChange={(event) => void savePreferences({ region: event.target.value }).catch((error: unknown) => {
                console.error("Could not save region preference:", error);
              })}>
              {REGIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <div className="settings-row settings-feature-hidden">
            <span><b>Learned artists</b><small>{learnedArtists.join(", ") || "Your listening taste is still learning"}</small></span>
          </div>
          <div className="settings-actions">
            <button className="pill ghost settings-feature-hidden" disabled={busy || !mixes.canRefresh} onClick={() => {
              if (!mixes.refreshMyMixes()) return;
              toast("Refreshing your mixes. This can be done once per mix day.");
            }}>Refresh my mixes</button>
            <button className="pill ghost settings-feature-hidden" disabled={busy} onClick={() => void clearTaste()}>Clear taste</button>
            <button className="pill ghost" disabled={busy} onClick={() => void clearHistory()}>Clear history</button>
          </div>
          {mixes.error && <p className="muted small" role="status">{mixes.error}</p>}
        </div>
      </details>
    </section>
  );
}
