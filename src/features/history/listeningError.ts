import type { FirestoreError } from "firebase/firestore";

export function listeningErrorMessage(error: Pick<FirestoreError, "code">, data?: string): string {
  if (error.code === "permission-denied") {
    return `${data ?? "Listening history, searches and daily mixes"} ${data ? "is" : "are"} blocked by Firestore permissions. Publish the account data rules described in the README, then try again.`;
  }
  if (error.code === "unauthenticated") {
    return "Your session could not be verified. Sign out and sign in again.";
  }
  if (error.code === "unavailable") {
    return "Couldn't connect to listening history, searches and daily mixes. Check your connection and try again.";
  }
  return "Couldn't load listening history, searches or daily mixes. Check your connection and Firestore configuration.";
}
