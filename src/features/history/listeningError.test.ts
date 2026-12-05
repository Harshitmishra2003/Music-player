import { describe, expect, it } from "vitest";
import { listeningErrorMessage } from "./listeningError";

describe("listening data errors", () => {
  it("explains permission failures without blaming connectivity", () => {
    expect(listeningErrorMessage({ code: "permission-denied" })).toContain("Firestore permissions");
    expect(listeningErrorMessage({ code: "permission-denied" }, "Search history"))
      .toContain("Search history is blocked");
  });

  it("suggests signing in again for an invalid session", () => {
    expect(listeningErrorMessage({ code: "unauthenticated" })).toContain("Sign out and sign in again");
  });

  it("identifies connection failures and preserves a fallback", () => {
    expect(listeningErrorMessage({ code: "unavailable" })).toContain("Check your connection");
    expect(listeningErrorMessage({ code: "unknown" })).toContain("Firestore configuration");
  });
});
