import type { FirestoreError } from "firebase/firestore";

export function listeningErrorMessage(error: Pick<FirestoreError, "code">): string {
  if (error.code === "permission-denied") {
    return "Listening history and daily mixes are blocked by Firestore permissions. Ask the app administrator to update the rules.";
  }
  if (error.code === "unauthenticated") {
    return "Your session could not be verified. Sign out and sign in again.";
  }
  if (error.code === "unavailable") {
    return "Couldn't connect to listening history and daily mixes. Check your connection and try again.";
  }
  return "Couldn't load listening history or daily mixes. Check your connection and Firestore configuration.";
}
