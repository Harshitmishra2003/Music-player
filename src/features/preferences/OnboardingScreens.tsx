import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { Singer } from "@/shared/types";
import { useToast } from "@/shared/Toast";
import { hasYouTubeKey, searchSingers } from "@/features/music/youtube";
import { CURATED_SINGERS, TOP_INDIA_SINGER_IDS } from "./singers";
import { SUPPORTED_LANGUAGES } from "./languages";
import { singerImage } from "./singerImage";
import { usePreferences } from "./PreferencesContext";

export function LanguageScreen() {
  const nav = useNavigate();
  const { preferences, setLanguages } = usePreferences();
  const [languages, setSelected] = useState(preferences.languages);
  const toggle = (code: string) => setSelected((current) =>
    current.includes(code) ? current.filter((item) => item !== code) : [...current, code]);
  return (
    <main className="auth-card onboarding-screen">
      <p className="eyebrow">SETUP · 1 OF 2</p>
      <h2>Choose your languages</h2>
      <div className="chip-grid">
        {SUPPORTED_LANGUAGES.map((language) => (
          <button key={language.code} type="button" className={`chip${languages.includes(language.code) ? " selected" : ""}`}
            aria-pressed={languages.includes(language.code)} onClick={() => toggle(language.code)}>
            {languages.includes(language.code) ? "✓ " : ""}{language.name} · {language.nativeName}
          </button>
        ))}
      </div>
      <button className="pill" disabled={!languages.length} onClick={async () => {
        await setLanguages(languages);
        nav("/onboarding/singers");
      }}>Continue</button>
    </main>
  );
}

function SingerAvatar({ singer }: { singer: Singer }) {
  const [fetched, setFetched] = useState<{ name: string; url: string } | null>(null);
  useEffect(() => {
    if (singer.thumbnail) return;
    let live = true;
    void singerImage(singer.name).then((url) => { if (live) setFetched({ name: singer.name, url }); });
    return () => { live = false; };
  }, [singer.name, singer.thumbnail]);
  const src = singer.thumbnail || (fetched?.name === singer.name ? fetched.url : "");
  return (
    <span className="singer-avatar" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : singer.name.charAt(0)}
    </span>
  );
}

export function SingersScreen() {
  const nav = useNavigate();
  const toast = useToast();
  const { preferences, savePreferences } = usePreferences();
  const [selected, setSelected] = useState<Singer[]>(preferences.singers);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Singer[]>([]);
  const [searching, setSearching] = useState(false);

  const query = text.trim().toLowerCase();
  const listed = useMemo(() => {
    const chosen = new Set(selected.map((singer) => singer.id));
    const rank = (singer: Singer) => {
      const top = TOP_INDIA_SINGER_IDS.indexOf(singer.id);
      return top >= 0 ? top : singer.language === "en" ? 100 : 200;
    };
    const catalogue = CURATED_SINGERS
      .filter((singer) => !chosen.has(singer.id) &&
        (preferences.languages.includes(singer.language) || singer.language === "en" || TOP_INDIA_SINGER_IDS.includes(singer.id)))
      .sort((a, b) => rank(a) - rank(b));
    const matches = query ? catalogue.filter((singer) => singer.name.toLowerCase().includes(query)) : catalogue;
    const extra = found.filter((singer) => !chosen.has(singer.id) && !matches.some((item) => item.id === singer.id));
    return [...selected, ...matches, ...extra];
  }, [selected, preferences.languages, query, found]);

  const toggle = (singer: Singer) => {
    if (selected.some((item) => item.id === singer.id)) {
      setSelected((current) => current.filter((item) => item.id !== singer.id));
    } else if (selected.length >= 5) {
      toast("You can pick up to 5 singers");
    } else {
      setSelected((current) => [...current, singer]);
    }
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    if (query.length < 3 || !hasYouTubeKey) return;
    setSearching(true);
    try {
      setFound(await searchSingers(text.trim(), preferences.languages[0] ?? ""));
    } catch (error) {
      console.error("Singer search failed:", error);
      toast("Couldn't search for singers right now.");
    } finally {
      setSearching(false);
    }
  };

  const finish = async (skip = false) => {
    await savePreferences({ singers: skip ? [] : selected, onboardingDone: true });
    nav("/");
  };

  return (
    <main className="auth-card onboarding-screen">
      <p className="eyebrow">SETUP · 2 OF 2</p>
      <h2>Choose favourite singers</h2>
      <p>{selected.length} / 5 selected</p>
      <form className="inline-form" onSubmit={search}>
        <input placeholder="Search singers" value={text} onChange={(event) => setText(event.target.value)} aria-label="Search singers" />
        {hasYouTubeKey && <button className="pill ghost" type="submit" disabled={query.length < 3 || searching}>
          {searching ? "Searching..." : "Find on YouTube"}
        </button>}
      </form>
      {!listed.length && <p className="muted">No singers match. Try “Find on YouTube”.</p>}
      <div className="singer-grid">
        {listed.map((singer) => {
          const on = selected.some((item) => item.id === singer.id);
          return (
            <button key={singer.id} type="button" className={`singer-card${on ? " selected" : ""}`}
              aria-pressed={on} onClick={() => toggle(singer)}>
              <SingerAvatar singer={singer} />
              <span className="singer-name">{on ? "✓ " : ""}{singer.name}</span>
            </button>
          );
        })}
      </div>
      <div className="row">
        <button className="pill ghost" onClick={() => nav("/onboarding/language")}>Back</button>
        <button className="pill ghost" onClick={() => void finish(true)}>Skip</button>
        <button className="pill" onClick={() => void finish(false)}>Done</button>
      </div>
    </main>
  );
}
