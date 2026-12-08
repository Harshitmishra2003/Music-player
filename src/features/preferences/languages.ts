export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  relevanceLanguage: string;
  keywords: string[];
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "hi", name: "Hindi", nativeName: "हिन्दी", relevanceLanguage: "hi", keywords: ["hindi songs", "bollywood"] },
  { code: "en", name: "English", nativeName: "English", relevanceLanguage: "en", keywords: ["english songs", "pop"] },
  { code: "te", name: "Telugu", nativeName: "తెలుగు", relevanceLanguage: "te", keywords: ["telugu songs", "tollywood"] },
  { code: "ta", name: "Tamil", nativeName: "தமிழ்", relevanceLanguage: "ta", keywords: ["tamil songs", "kollywood"] },
  { code: "ml", name: "Malayalam", nativeName: "മലയാളം", relevanceLanguage: "ml", keywords: ["malayalam songs", "mollywood"] },
  { code: "kn", name: "Kannada", nativeName: "ಕನ್ನಡ", relevanceLanguage: "kn", keywords: ["kannada songs", "sandalwood"] },
  { code: "pa", name: "Punjabi", nativeName: "ਪੰਜਾਬੀ", relevanceLanguage: "pa", keywords: ["punjabi songs", "bhangra"] },
  { code: "bn", name: "Bengali", nativeName: "বাংলা", relevanceLanguage: "bn", keywords: ["bengali songs"] },
  { code: "mr", name: "Marathi", nativeName: "मराठी", relevanceLanguage: "mr", keywords: ["marathi songs"] },
  { code: "gu", name: "Gujarati", nativeName: "ગુજરાતી", relevanceLanguage: "gu", keywords: ["gujarati songs"] },
  { code: "ko", name: "Korean", nativeName: "한국어", relevanceLanguage: "ko", keywords: ["korean songs", "kpop"] },
  { code: "es", name: "Spanish", nativeName: "Español", relevanceLanguage: "es", keywords: ["spanish songs", "latin"] },
];
