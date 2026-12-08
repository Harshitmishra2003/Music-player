const KEY = "musicplayer:singer-image-v1:";
const pending = new Map<string, Promise<string>>();

/** Wikipedia summaries are free and CORS-enabled, so photos cost no YouTube quota. */
export function singerImage(name: string): Promise<string> {
  const key = KEY + name;
  try {
    const hit = localStorage.getItem(key);
    if (hit !== null) return Promise.resolve(hit);
  } catch { /* storage unavailable */ }
  const existing = pending.get(key);
  if (existing) return existing;
  const request = fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.replace(/ /g, "_"))}?redirect=true`)
    .then(async (response) => {
      if (!response.ok) return "";
      const data = await response.json() as { thumbnail?: { source?: string } };
      return data.thumbnail?.source ?? "";
    })
    .catch(() => "")
    .then((url) => {
      try { localStorage.setItem(key, url); } catch { /* ignore */ }
      return url;
    })
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
