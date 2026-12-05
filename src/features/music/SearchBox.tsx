import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { SearchIcon } from "@/shared/icons";
import { useListening } from "@/features/history";
import { hasYouTubeKey, searchSongsPage } from "./youtube";

export function SearchBox({ value, onChange, onSubmit }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const id = useId();
  const { recordSearch } = useListening();
  const [result, setResult] = useState<{ query: string; suggestions: string[]; error: string }>({ query: "", suggestions: [], error: "" });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const query = value.trim();
    if (!hasYouTubeKey || query.length < 2) return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchSongsPage(query).then(({ songs }) => {
        if (active) {
          setResult({ query, suggestions: Array.from(new Set(songs.map((song) => `${song.title} ${song.artist}`))).slice(0, 5), error: "" });
        }
      }).catch((reason: unknown) => {
        console.error("Could not load search suggestions:", reason);
        if (active) setResult({ query, suggestions: [], error: "Suggestions unavailable." });
      });
    }, 800);
    return () => { active = false; window.clearTimeout(timer); };
  }, [value]);

  const suggestions = result.query === value.trim() ? result.suggestions : [];
  const showSuggestions = open && suggestions.length > 0;
  const selectSuggestion = (suggestion: string) => {
    onChange(suggestion);
    setOpen(false);
    setActiveIndex(-1);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setOpen(false);
    void recordSearch(value);
    onSubmit();
  };
  return (
    <form className={`searchbox${showSuggestions ? " suggestions-open" : ""}`} onSubmit={submit} role="search">
      <SearchIcon />
      <input type="search" aria-label="Search music" placeholder="What do you want to listen to?"
        role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions}
        aria-controls={showSuggestions ? id : undefined}
        aria-activedescendant={showSuggestions && activeIndex >= 0 && activeIndex < suggestions.length ? `${id}-${activeIndex}` : undefined}
        value={value} onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); setActiveIndex(-1); }}
        onChange={(event) => { onChange(event.target.value); setOpen(true); setActiveIndex(-1); }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) { setOpen(false); setActiveIndex(-1); }
          else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && suggestions.length) {
            event.preventDefault();
            setOpen(true);
            setActiveIndex((index) => event.key === "ArrowDown"
              ? (index + 1) % suggestions.length
              : (index <= 0 ? suggestions.length - 1 : index - 1));
          } else if (event.key === "Enter" && showSuggestions && activeIndex >= 0 && activeIndex < suggestions.length) {
            event.preventDefault();
            selectSuggestion(suggestions[activeIndex]);
          }
        }} />
      {showSuggestions && <ul className="search-suggestions" id={id} role="listbox">
        {suggestions.map((item, index) => <li key={item} id={`${id}-${index}`} role="option"
          aria-selected={index === activeIndex} onPointerDown={(event) => event.preventDefault()}
          onClick={() => selectSuggestion(item)}>{item}</li>)}
      </ul>}
      {result.query === value.trim() && result.error && <span className="small" role="status">{result.error}</span>}
    </form>
  );
}
