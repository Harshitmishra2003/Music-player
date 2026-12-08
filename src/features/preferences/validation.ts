import type { Singer, UserPreferences } from "@/shared/types";
import { SUPPORTED_LANGUAGES } from "./languages";

export function isValidPreferences(value: Partial<UserPreferences>): boolean {
  if (!Array.isArray(value.languages) || value.languages.length < 1) return false;
  const known = new Set(SUPPORTED_LANGUAGES.map((language) => language.code));
  if (value.languages.some((code) => !known.has(code))) return false;
  if (new Set(value.languages).size !== value.languages.length) return false;
  if (!Array.isArray(value.singers) || value.singers.length > 5) return false;
  const ids = value.singers.map((singer: Singer) => singer.id);
  return new Set(ids).size === ids.length;
}