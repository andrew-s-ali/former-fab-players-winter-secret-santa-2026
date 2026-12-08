import { describe, expect, it } from "vitest";
import { countdownPhase, formatCandidates } from "./countdown";

const config = {
  signupsCloseAt: "2026-09-17",
  exchangeCandidates: ["2026-12-05", "2026-12-12", "2026-12-19"],
  exchangeAt: null as string | null,
};

describe("countdownPhase", () => {
  it("counts down to sign-ups closing", () => {
    const phase = countdownPhase(new Date("2026-09-10T00:00:00Z"), config);

    expect(phase).toEqual({ kind: "before-signups", days: 7 });
  });

  it("reports sign-ups closed while the exchange date is undecided", () => {
    const phase = countdownPhase(new Date("2026-10-01T00:00:00Z"), config);

    expect(phase.kind).toBe("signups-closed");
  });

  it("counts down to the exchange once a date is chosen", () => {
    const phase = countdownPhase(new Date("2026-12-01T00:00:00Z"), {
      ...config,
      exchangeAt: "2026-12-05",
    });

    expect(phase).toEqual({ kind: "before-exchange", days: 4 });
  });

  // The configured instant is midnight as the day *begins*, so treating it as
  // the end told everybody over breakfast that the exchange had happened.
  it("says it is exchange day for the whole of the day", () => {
    const settled = { ...config, exchangeAt: "2026-12-12T05:00:00Z" };

    for (const now of ["2026-12-12T05:00:00Z", "2026-12-13T04:59:59Z"]) {
      expect(countdownPhase(new Date(now), settled).kind).toBe("exchange-day");
    }
    expect(countdownPhase(new Date("2026-12-13T05:00:00Z"), settled).kind).toBe(
      "after-exchange"
    );
  });

  it("closes out once the exchange has happened", () => {
    const phase = countdownPhase(new Date("2026-12-06T00:00:00Z"), {
      ...config,
      exchangeAt: "2026-12-05",
    });

    expect(phase.kind).toBe("after-exchange");
  });
});

describe("formatCandidates", () => {
  it("lists the candidate dates in prose", () => {
    expect(formatCandidates(config.exchangeCandidates)).toBe(
      "5, 12 or 19 December"
    );
  });
});
