import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { doc, onSnapshot, runTransaction } from "firebase/firestore";
import type { FirestoreError } from "firebase/firestore";
import { useAuth } from "@/features/auth";
import { db } from "@/services/firebase";
import { useToast } from "@/shared/Toast";
import type { Singer, UserPreferences } from "@/shared/types";
import { isValidPreferences } from "./validation";
import { setChosenSingerTaste } from "@/features/music/taste";

interface PreferencesValue {
  preferences: UserPreferences;
  loaded: boolean;
  synced: boolean;
  error: string;
  savePreferences: (value: Partial<UserPreferences>) => Promise<void>;
  setLanguages: (languages: string[]) => Promise<void>;
  setSingers: (singers: Singer[]) => Promise<void>;
}

const defaultPreferences: UserPreferences = { languages: [], singers: [], onboardingDone: false, updatedAt: 0 };
const PreferencesContext = createContext<PreferencesValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("usePreferences must be used inside <PreferencesProvider>");
  return value;
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePreferencesOptional(): PreferencesValue | null {
  return useContext(PreferencesContext);
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const toast = useToast();
  const [preferences, setPreferences] = useState<UserPreferences>(defaultPreferences);
  const [loaded, setLoaded] = useState(false);
  const [synced, setSynced] = useState(false);
  const [error, setError] = useState("");

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setLoaded(false);
    setSynced(false);
    setPreferences(defaultPreferences);
    setError("");
    if (!uid) return;
    const ref = doc(db, "users", uid, "recommendationData", "preferences");
    return onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
      const value = snapshot.data();
      if (snapshot.metadata.fromCache && !snapshot.exists()) {
        setLoaded(false);
        setSynced(false);
        setError("Waiting to confirm your preferences with the server.");
        return;
      }
      const next: UserPreferences = snapshot.exists() ? {
        languages: Array.isArray(value?.languages) ? value.languages : [],
        singers: Array.isArray(value?.singers) ? value.singers : [],
        ...(typeof value?.region === "string" ? { region: value.region } : {}),
        onboardingDone: value?.onboardingDone === true,
        updatedAt: typeof value?.updatedAt === "number" ? value.updatedAt : 0,
      } : defaultPreferences;
      setPreferences(next);
      setLoaded(true);
      setSynced(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      setError("");
    }, (failure: FirestoreError) => {
      console.error("Could not load preferences:", failure);
      setLoaded(false);
      setSynced(false);
      setError("Couldn't load your language and singer preferences.");
    });
  }, [uid]);

  const savePreferences = useCallback(async (value: Partial<UserPreferences>) => {
    if (!uid) return;
    const updatedAt = Date.now();
    try {
      await runTransaction(db, async (transaction) => {
        const ref = doc(db, "users", uid, "recommendationData", "preferences");
        const snapshot = await transaction.get(ref);
        const current = snapshot.data() ?? {};
        const currentPreferences: UserPreferences = {
          languages: Array.isArray(current.languages) ? current.languages : [],
          singers: Array.isArray(current.singers) ? current.singers : [],
          ...(typeof current.region === "string" ? { region: current.region } : {}),
          onboardingDone: current.onboardingDone === true,
          updatedAt: typeof current.updatedAt === "number" ? current.updatedAt : 0,
        };
        const next: UserPreferences = { ...currentPreferences, ...value, updatedAt };
        if (!isValidPreferences(next)) throw new Error("Choose at least one language and no more than 5 singers.");
        transaction.set(ref, { ...value, updatedAt }, { merge: true });
      });
      if (value.singers) {
        await setChosenSingerTaste(uid, value.singers.map((singer) => singer.name));
      }
    } catch (failure) {
      console.error("Could not save preferences:", failure);
      toast(failure instanceof Error && failure.message.startsWith("Choose ")
        ? failure.message
        : "Couldn't save your preferences.");
      throw failure;
    }
  }, [uid, toast]);

  const setLanguages = useCallback((languages: string[]) => savePreferences({ languages }), [savePreferences]);
  const setSingers = useCallback((singers: Singer[]) => savePreferences({ singers }), [savePreferences]);
  const value = useMemo(() => ({ preferences, loaded, synced, error, savePreferences, setLanguages, setSingers }),
    [preferences, loaded, synced, error, savePreferences, setLanguages, setSingers]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}