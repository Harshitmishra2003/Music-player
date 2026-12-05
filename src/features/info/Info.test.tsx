import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { About, Help } from "./Info";

describe("information pages", () => {
  it("introduces discovery, playlists, daily mixes and local music", () => {
    const markup = renderToStaticMarkup(<MemoryRouter><About /></MemoryRouter>);
    expect(markup).toContain("Find your next favourite");
    expect(markup).toContain("Made for you");
    expect(markup).toContain("Bring your own music");
    expect(markup).toContain('href="/help"');
  });

  it("offers a developer and administrator contact with a working email link", () => {
    const markup = renderToStaticMarkup(<MemoryRouter><Help /></MemoryRouter>);
    expect(markup).toContain("Harshit Mishra");
    expect(markup).toContain('href="mailto:hm4554126@gmail.com"');
    expect(markup).toContain("DEVELOPER &amp; ADMINISTRATOR");
  });
});
