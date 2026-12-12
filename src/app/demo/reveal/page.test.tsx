import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DemoRevealPage, { metadata } from "./page";
import * as demoLib from "@/lib/demo";
import { soloPick } from "@/lib/pairing";
import { testCommander, testSelfCards } from "@/test-support/cards";

vi.mock("@/lib/demo", async (importOriginal) => ({
  // `stableRandom` is real: it is pure, and the seeded draw is what makes the
  // cards under the ring match the ones the demo's private links show.
  ...(await importOriginal<typeof import("@/lib/demo")>()),
  readDemoEvent: vi.fn(),
  readDemoSelections: vi.fn(() => []),
  readDemoWorkspace: vi.fn(() => ({ decklistUrl: null, notes: "" })),
}));

describe("DemoRevealPage", () => {
  const mockRevealedEvent = {
    participants: [
      {
        id: "demo-1",
        name: "Alice Adventurer",
        email: "someone@example.com",
        recipientId: "demo-2",
        token: "demo-tok-1",
        selfCards: testSelfCards(),
        colorVeto: null,
        themeVeto: null,
        themeWish: null,
        discord: null,
        exchangeRanking: null,
      },
      {
        id: "demo-2",
        name: "Bob Builder",
        email: "someone@example.com",
        recipientId: "demo-1",
        token: "demo-tok-2",
        selfCards: testSelfCards(),
        colorVeto: null,
        themeVeto: null,
        themeWish: null,
        discord: null,
        exchangeRanking: null,
      },
    ],
    revealedAt: "2026-12-25T00:00:00.000Z",
  };

  const mockLockedEvent = {
    participants: [
      {
        id: "demo-1",
        name: "Alice Adventurer",
        email: "someone@example.com",
        recipientId: "demo-2",
        token: "demo-tok-1",
        selfCards: testSelfCards(),
        colorVeto: null,
        themeVeto: null,
        themeWish: null,
        discord: null,
        exchangeRanking: null,
      },
      {
        id: "demo-2",
        name: "Bob Builder",
        email: "someone@example.com",
        recipientId: "demo-1",
        token: "demo-tok-2",
        selfCards: testSelfCards(),
        colorVeto: null,
        themeVeto: null,
        themeWish: null,
        discord: null,
        exchangeRanking: null,
      },
    ],
    revealedAt: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exports appropriate metadata for demo reveal page", () => {
    expect(metadata).toEqual({
      title: "Demo reveal",
      robots: { index: false, follow: false },
    });
  });

  it("renders locked explanation when reveal day is locked instead of 404ing", () => {
    vi.mocked(demoLib.readDemoEvent).mockReturnValue(mockLockedEvent);

    render(<DemoRevealPage />);

    expect(
      screen.getByText(/Demo — invented people, not the real draw/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: /reveal day is locked/i })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/re-seed with/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/npm run seed:demo -- --revealed/i)
    ).toBeInTheDocument();
  });

  it("renders the DemoBadge, heading, RevealRing, and back link when revealed", () => {
    vi.mocked(demoLib.readDemoEvent).mockReturnValue(mockRevealedEvent);

    render(<DemoRevealPage />);

    expect(
      screen.getByText(/Demo — invented people, not the real draw/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 1, name: /who had who/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /reveal the next one/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /← back to the demo links/i })
    ).toHaveAttribute("href", "/demo");
  });

  // A saved decklist with no commander recorded gave a button that showed a
  // link and marked no card.
  it("marks a card for everybody who has a decklist saved", async () => {
    sessionStorage.clear();
    vi.mocked(demoLib.readDemoEvent).mockReturnValue(mockRevealedEvent);
    vi.mocked(demoLib.readDemoSelections).mockReturnValue(
      ["demo-1", "demo-2"].flatMap((recipientId) =>
        ["x", "y"].map((id) => ({
          selectorId: "someone",
          recipientId,
          card: soloPick(testCommander(`${recipientId}-${id}`)),
        }))
      )
    );
    // The second builder: the one the every-other-builder rule left undecided.
    vi.mocked(demoLib.readDemoWorkspace).mockImplementation((id) => ({
      decklistUrl: id === "demo-2" ? "https://moxfield.com/decks/demo" : null,
      notes: "",
    }));
    render(<DemoRevealPage />);
    const next = () => screen.getByRole("button", { name: /reveal the next one/i });

    await userEvent.click(next());
    await userEvent.click(next());
    await userEvent.click(
      screen.getByRole("button", { name: /reveal what Bob Builder built/i })
    );

    expect(screen.getByText(/built this one/i)).toBeInTheDocument();
  });

  it("strictly does not import store or netlify blobs", async () => {
    const pageSource = await readFile("src/app/demo/reveal/page.tsx", "utf8");
    const forbiddenRegex = /import\s+.*from\s+["'].*(?:store|@netlify\/blobs).*["']/g;
    expect(pageSource.match(forbiddenRegex)).toBeNull();
  });
});
