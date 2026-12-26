export function cleanSongTitle(title: string): string {
  return title
    .replace(/\s*[([](official[^)\]]*|lyrics?[^)\]]*|audio[^)\]]*|video[^)\]]*)[)\]]/gi, "")
    .replace(/\s*[([]\s*(?:2|4|8)\s*k\s+(?:official\s+)?(?:full\s+)?(?:music\s+)?videos?\s*[)\]]/gi, "")
    .replace(/\s*\|\s*(?:(?:2|4|8)\s*k\s+)?(?:official\s+)?(?:full\s+)?(?:music\s+)?videos?(?:\s+(?:2|4|8)\s*k)?\s*(?=\||$)/gi, " ")
    .replace(/\s*\|\s*(?:2|4|8)\s*k\s*(?=\||$)/gi, " ")
    .replace(/\s+(?:[-–—:]\s*)?(?:(?:2|4|8)\s*k\s+(?:official\s+)?(?:full\s+)?(?:music\s+)?videos?|(?:official\s+)?(?:full\s+)?(?:music\s+)?videos?\s+(?:2|4|8)\s*k)(?=\s*(?:\||$))/gi, "")
    .replace(/\s*(?:[-–—|:]\s*)?(?:official\s+)?music\s+videos?\s*$/i, "")
    .replace(/\s*[-–—:]\s*(?:2|4|8)\s*k\s*$/i, "")
    .replace(/(?<![\p{L}\p{N}])(?:2|4|8)\s*k(?![\p{L}\p{N}])/giu, "")
    .replace(/\s*[([]\s*[)\]]/g, "")
    .replace(/([([])\s+/g, "$1")
    .replace(/\s+([)\]])/g, "$1")
    .replace(/ {2,}/g, " ")
    .trim();
}
